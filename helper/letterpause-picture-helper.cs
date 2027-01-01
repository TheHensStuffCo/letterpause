// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2027 The HensStuff Co
//
// Letterpause picture helper. It lists scanners, scans one page, or reads the words in a picture.
// It uses only parts of Windows: WIA for scanners and Windows.Media.Ocr for reading.
// It has no network code and writes no logs. Words from a letter go only to standard output.
//
//   letterpause-picture-helper.exe list
//   letterpause-picture-helper.exe scan <id> <outfile.png> [color|grey] [feeder]
//   letterpause-picture-helper.exe read <imagefile> [0|90|180|270]
//
// Every answer is one line of JSON. Exit code: 0 worked, 2 wrong use, 3 failed.

using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Windows.Foundation;
using Windows.Globalization;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage.Streams;

[assembly: AssemblyTitle("Letterpause picture helper")]
[assembly: AssemblyProduct("Letterpause")]
[assembly: AssemblyCompany("The HensStuff Co")]
[assembly: AssemblyCopyright("AGPL-3.0-only")]
[assembly: AssemblyVersion("0.1.0.0")]

internal sealed class Failure : Exception
{
    public readonly string Code;
    public Failure(string code) : base(code) { Code = code; }
}

internal static class Program
{
    private const int ScanDpi = 300;
    private const int ScannerType = 1;
    private const int WideBed = 9000; // thousandths of an inch
    private const string WiaBmp = "{B96B3CAB-0728-11D3-9D7B-0000F81EF32E}";
    private const long MaxFileBytes = 50L * 1024 * 1024;
    private const double MaxPixels = 40e6;

    [DllImport("kernel32.dll")]
    private static extern uint SetErrorMode(uint mode);

    [STAThread]
    private static int Main(string[] args)
    {
        SetErrorMode(0x8003); // no Windows error boxes
        int exit = 0;
        string answer;
        try
        {
            string command = args.Length > 0 ? args[0] : "";
            if (command == "list" && args.Length == 1) answer = List();
            else if (command == "scan" && args.Length >= 3 && args.Length <= 5) answer = Scan(args[1], args[2], args.Length >= 4 ? args[3] : "color", args.Length == 5 ? args[4] : null);
            else if (command == "read" && (args.Length == 2 || args.Length == 3)) answer = Read(args[1], args.Length == 3 ? args[2] : "0");
            else throw new Failure("usage");
        }
        catch (Exception error)
        {
            string code = CodeFor(error);
            exit = code == "usage" ? 2 : 3;
            answer = "{\"ok\":false,\"error\":" + Json(code) + "}";
        }
        byte[] bytes = new UTF8Encoding(false).GetBytes(answer + "\n");
        using (Stream output = Console.OpenStandardOutput()) output.Write(bytes, 0, bytes.Length);
        return exit;
    }

    // ---- scanners -------------------------------------------------------

    private static dynamic DeviceManager()
    {
        Type type = Type.GetTypeFromProgID("WIA.DeviceManager");
        if (type == null) throw new Failure("wia_missing");
        return Activator.CreateInstance(type);
    }

    private static string List()
    {
        List<string> items = new List<string>();
        foreach (dynamic info in DeviceManager().DeviceInfos)
        {
            if ((int)info.Type == ScannerType) items.Add(Describe(info));
        }
        return "{\"ok\":true,\"scanners\":[" + string.Join(",", items.ToArray()) + "]}";
    }

    // Windows always lists a scanner that a driver added as software, also when nothing is connected.
    private static string Describe(dynamic info)
    {
        object name = GetValue(info.Properties, 7);
        string plug = Convert.ToString(GetValue(info.Properties, 16), CultureInfo.InvariantCulture);
        bool software = plug != null && plug.StartsWith(@"\\?\root#", StringComparison.OrdinalIgnoreCase);
        return "{\"id\":" + Json((string)info.DeviceID) + ",\"name\":" + Json(name == null ? "Scanner" : Convert.ToString(name, CultureInfo.InvariantCulture)) + (software ? ",\"software\":true}" : "}");
    }

    private static string Scan(string id, string outFile, string mode, string source)
    {
        if (mode != "color" && mode != "grey") throw new Failure("usage");
        if (source != null && source != "feeder") throw new Failure("usage");
        string target = LocalPath(outFile);
        if (!target.EndsWith(".png", StringComparison.OrdinalIgnoreCase)) throw new Failure("usage");
        if (!Directory.Exists(Path.GetDirectoryName(target))) throw new Failure("folder_missing");
        if (File.Exists(target) || Directory.Exists(target)) throw new Failure("file_exists");

        dynamic found = null;
        foreach (dynamic info in DeviceManager().DeviceInfos)
        {
            if ((int)info.Type == ScannerType && string.Equals((string)info.DeviceID, id, StringComparison.OrdinalIgnoreCase)) { found = info; break; }
        }
        if (found == null) throw new Failure("scanner_not_found");

        dynamic device = found.Connect();
        bool feeder = ChooseSource(device, source == "feeder");
        if ((int)device.Items.Count < 1) throw new Failure("scan_failed");
        dynamic item = device.Items[1];
        SetValue(item.Properties, 6146, mode == "grey" ? 2 : 1); // colour or grey
        SetValue(item.Properties, 6147, ScanDpi);
        SetValue(item.Properties, 6148, ScanDpi);
        int dpiX = IntValue(item.Properties, 6147, ScanDpi);
        int dpiY = IntValue(item.Properties, 6148, ScanDpi);
        SetArea(device, item, feeder, dpiX, dpiY);

        dynamic image = item.Transfer(WiaBmp);
        byte[] data = (byte[])image.FileData.BinaryData;
        int width, height;
        SavePng(data, target, dpiX, dpiY, out width, out height);
        return "{\"ok\":true,\"width\":" + Num(width) + ",\"height\":" + Num(height) + ",\"dpi\":" + Num(dpiX) + ",\"source\":" + Json(feeder ? "feeder" : "flatbed") + "}";
    }

    // Letter size, from the corner. On glass wider than a letter the page can lie anywhere, so all of it is scanned.
    private static void SetArea(dynamic device, dynamic item, bool feeder, int dpiX, int dpiY)
    {
        int width = (int)(8.5 * dpiX);
        int height = 11 * dpiY;
        int bedWidth = IntValue(item.Properties, 3074, IntValue(device.Properties, 3074, 0));
        int bedHeight = IntValue(item.Properties, 3075, IntValue(device.Properties, 3075, 0));
        if (!feeder && bedWidth > WideBed && bedHeight > 0)
        {
            width = (int)((long)bedWidth * dpiX / 1000);
            height = (int)((long)bedHeight * dpiY / 1000);
        }
        SetValue(item.Properties, 6149, 0);
        SetValue(item.Properties, 6150, 0);
        SetUpTo(item.Properties, 6151, width);
        SetUpTo(item.Properties, 6152, height);
    }

    private static void SavePng(byte[] data, string target, int dpiX, int dpiY, out int width, out int height)
    {
        bool started = false;
        try
        {
            using (MemoryStream memory = new MemoryStream(data, false))
            using (Bitmap bitmap = new Bitmap(memory))
            {
                width = bitmap.Width;
                height = bitmap.Height;
                bitmap.SetResolution(dpiX, dpiY);
                using (FileStream file = new FileStream(target, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None))
                {
                    started = true;
                    bitmap.Save(file, ImageFormat.Png);
                }
            }
        }
        catch (Exception)
        {
            if (started) { try { File.Delete(target); } catch (Exception) { } }
            throw new Failure("save_failed");
        }
    }

    // Uses the feeder only when it has paper in it. A scanner with no glass must have paper.
    // With feederOnly the glass is never used: no feeder, or no paper in it, is "paper_empty".
    private static bool ChooseSource(dynamic device, bool feederOnly)
    {
        int can = IntValue(device.Properties, 3086, 0);
        bool hasFeeder = (can & 1) != 0;
        bool hasGlass = (can & 2) != 0;
        if (!hasFeeder)
        {
            if (feederOnly) throw new Failure("paper_empty");
            return false;
        }
        bool paperReady = (IntValue(device.Properties, 3087, 0) & 1) != 0;
        if (!paperReady && (feederOnly || !hasGlass)) throw new Failure("paper_empty");
        SetValue(device.Properties, 3088, paperReady ? 1 : 2);
        // A scanner can refuse the choice. Then it could still scan the glass, so stop here.
        if (feederOnly && hasGlass && (IntValue(device.Properties, 3088, 0) & 1) == 0) throw new Failure("paper_empty");
        if (paperReady) SetValue(device.Properties, 3096, 1); // one page
        return paperReady;
    }

    private static dynamic FindProperty(dynamic properties, int id)
    {
        foreach (dynamic property in properties)
        {
            if ((int)property.PropertyID == id) return property;
        }
        return null;
    }

    private static object GetValue(dynamic properties, int id)
    {
        dynamic property = FindProperty(properties, id);
        return property == null ? null : (object)property.Value;
    }

    private static int IntValue(dynamic properties, int id, int fallback)
    {
        object value = GetValue(properties, id);
        try { return value == null ? fallback : Convert.ToInt32(value, CultureInfo.InvariantCulture); }
        catch (Exception) { return fallback; }
    }

    // Some scanners refuse some settings. The scan then uses the scanner's own value.
    private static void SetValue(dynamic properties, int id, int value)
    {
        dynamic property = FindProperty(properties, id);
        if (property == null) return;
        try { property.Value = value; }
        catch (COMException) { }
        catch (ArgumentException) { }
    }

    private static void SetUpTo(dynamic properties, int id, int value)
    {
        dynamic property = FindProperty(properties, id);
        if (property == null) return;
        int most = value;
        try { most = Math.Min(value, (int)property.SubTypeMax); } catch (Exception) { }
        SetValue(properties, id, most);
    }

    // ---- reading --------------------------------------------------------

    private static string Read(string imageFile, string turn)
    {
        BitmapRotation rotation;
        if (turn == "0") rotation = BitmapRotation.None;
        else if (turn == "90") rotation = BitmapRotation.Clockwise90Degrees;
        else if (turn == "180") rotation = BitmapRotation.Clockwise180Degrees;
        else if (turn == "270") rotation = BitmapRotation.Clockwise270Degrees;
        else throw new Failure("usage");
        string source = LocalPath(imageFile);
        if (!File.Exists(source)) throw new Failure("file_missing");
        OcrEngine engine = Engine();

        byte[] data;
        try
        {
            if (new FileInfo(source).Length > MaxFileBytes) throw new Failure("file_too_large");
            data = File.ReadAllBytes(source);
        }
        catch (IOException) { throw new Failure("file_unreadable"); }
        catch (UnauthorizedAccessException) { throw new Failure("file_unreadable"); }

        SoftwareBitmap bitmap;
        try
        {
            using (InMemoryRandomAccessStream stream = new InMemoryRandomAccessStream())
            using (DataWriter writer = new DataWriter(stream))
            {
                writer.WriteBytes(data);
                Finish(writer.StoreAsync());
                stream.Seek(0);
                BitmapDecoder decoder = Finish(BitmapDecoder.CreateAsync(stream));
                double scale = Math.Min(1, Math.Sqrt(MaxPixels / ((double)decoder.PixelWidth * decoder.PixelHeight)));
                scale = Math.Min(scale, (double)OcrEngine.MaxImageDimension / Math.Max(decoder.PixelWidth, decoder.PixelHeight));
                BitmapTransform transform = new BitmapTransform();
                if (scale < 1)
                {
                    transform.ScaledWidth = (uint)Math.Max(1, Math.Floor(decoder.PixelWidth * scale));
                    transform.ScaledHeight = (uint)Math.Max(1, Math.Floor(decoder.PixelHeight * scale));
                    transform.InterpolationMode = BitmapInterpolationMode.Fant;
                }
                transform.Rotation = rotation;
                bitmap = Finish(decoder.GetSoftwareBitmapAsync(BitmapPixelFormat.Bgra8, BitmapAlphaMode.Premultiplied, transform,
                    ExifOrientationMode.RespectExifOrientation, ColorManagementMode.DoNotColorManage));
            }
        }
        catch (Exception) { throw new Failure("not_a_picture"); }

        using (bitmap)
        {
            OcrResult result = Finish(engine.RecognizeAsync(bitmap));
            StringBuilder json = new StringBuilder("{\"ok\":true,\"width\":");
            json.Append(Num(bitmap.PixelWidth)).Append(",\"height\":").Append(Num(bitmap.PixelHeight));
            json.Append(",\"language\":").Append(Json(engine.RecognizerLanguage.LanguageTag));
            json.Append(",\"angle\":").Append(result.TextAngle.HasValue ? Num(result.TextAngle.Value) : "null").Append(",\"words\":[");
            int line = 0;
            bool first = true;
            foreach (OcrLine ocrLine in result.Lines)
            {
                foreach (OcrWord word in ocrLine.Words)
                {
                    if (!first) json.Append(',');
                    first = false;
                    json.Append("{\"text\":").Append(Json(word.Text)).Append(",\"line\":").Append(Num(line));
                    json.Append(",\"x\":").Append(Num(word.BoundingRect.X)).Append(",\"y\":").Append(Num(word.BoundingRect.Y));
                    json.Append(",\"w\":").Append(Num(word.BoundingRect.Width)).Append(",\"h\":").Append(Num(word.BoundingRect.Height)).Append('}');
                }
                line++;
            }
            return json.Append("]}").ToString();
        }
    }

    // Waits for Windows to finish. The app that starts this program sets the time limit.
    private static T Finish<T>(IAsyncOperation<T> work)
    {
        while (work.Status == AsyncStatus.Started) Thread.Sleep(5);
        return work.GetResults(); // throws when the work failed
    }

    private static OcrEngine Engine()
    {
        OcrEngine engine = null;
        foreach (Language language in OcrEngine.AvailableRecognizerLanguages)
        {
            bool us = string.Equals(language.LanguageTag, "en-US", StringComparison.OrdinalIgnoreCase);
            if (us || (engine == null && language.LanguageTag.StartsWith("en", StringComparison.OrdinalIgnoreCase)))
            {
                engine = OcrEngine.TryCreateFromLanguage(language) ?? engine;
                if (us && engine != null) break;
            }
        }
        if (engine == null) throw new Failure("no_english_reader");
        return engine;
    }

    // ---- small helpers --------------------------------------------------

    // Only files on this PC: a network path would make Windows open a connection.
    private static string LocalPath(string value)
    {
        string full;
        try { full = Path.GetFullPath(value); }
        catch (Exception) { throw new Failure("bad_path"); }
        if (full.Length < 3 || full[1] != ':' || full[2] != '\\') throw new Failure("bad_path");
        try { if (new DriveInfo(full.Substring(0, 1)).DriveType == DriveType.Network) throw new Failure("bad_path"); }
        catch (ArgumentException) { throw new Failure("bad_path"); }
        return full;
    }

    private static string CodeFor(Exception error)
    {
        Failure failure = error as Failure;
        if (failure != null) return failure.Code;
        if (error is TargetInvocationException && error.InnerException != null) return CodeFor(error.InnerException);
        if (error is OutOfMemoryException) return "out_of_memory";
        switch (unchecked((uint)Marshal.GetHRForException(error)))
        {
            case 0x80210002: return "paper_jam";
            case 0x80210003: return "paper_empty";
            case 0x80210004: return "paper_problem";
            case 0x80210005: return "offline";
            case 0x80210006: return "busy";
            case 0x80210007: return "warming_up";
            case 0x80210008: return "needs_attention";
            case 0x8021000A: return "offline";
            case 0x8021000D: return "busy";
            case 0x80210015: return "scanner_not_found";
            case 0x80210016: return "cover_open";
            case 0x80210064: return "cancelled";
            case 0x80004004: return "cancelled";
            case 0x800704C7: return "cancelled";
            case 0x80070005: return "no_access";
            default: return "failed";
        }
    }

    private static string Num(double value) { return Math.Round(value, 2).ToString("0.##", CultureInfo.InvariantCulture); }

    private static string Json(string value)
    {
        StringBuilder json = new StringBuilder("\"");
        foreach (char c in value ?? "")
        {
            if (c == '"' || c == '\\') json.Append('\\').Append(c);
            else if (c < ' ' || c > '~') json.Append("\\u").Append(((int)c).ToString("x4", CultureInfo.InvariantCulture));
            else json.Append(c);
        }
        return json.Append('"').ToString();
    }
}
