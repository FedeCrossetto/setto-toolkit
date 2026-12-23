// Ayudante de Setto para Windows: habla JSON por líneas con la app (ver win-helper.ts).
// Lo compila scripts/before-pack.mjs al armar el instalador; en desarrollo, la primera vez que se usa.
using System; using System.Diagnostics; using System.Reflection; using System.Runtime.InteropServices; using System.Text;
using System.Text.RegularExpressions; using System.Windows.Forms;
[assembly: AssemblyTitle("Ayudante de Setto")]
[assembly: AssemblyProduct("Setto")]
[assembly: AssemblyDescription("Lee la ventana de adelante y los archivos copiados, y pega con Ctrl+V")]
static class SettoFgHelper {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
  [DllImport("user32.dll")] static extern IntPtr GetDesktopWindow();
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
  [DllImport("user32.dll")] static extern bool IsClipboardFormatAvailable(uint f);
  [DllImport("user32.dll")] static extern bool OpenClipboard(IntPtr h);
  [DllImport("user32.dll")] static extern bool CloseClipboard();
  [DllImport("user32.dll")] static extern IntPtr GetClipboardData(uint f);
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern uint DragQueryFile(IntPtr h, uint i, StringBuilder s, int n);
  // Archivos copiados (CF_HDROP = 15), solo lectura. Si el portapapeles no cambió desde "last", ni se abre.
  static string Files(string line) {
    uint seq = GetClipboardSequenceNumber();
    var lm = Regex.Match(line, "\"last\"\\s*:\\s*(\\d+)");
    if (lm.Success && lm.Groups[1].Value == seq.ToString()) return "{\"seq\":" + seq + "}";
    var sb = new StringBuilder("{\"seq\":" + seq + ",\"files\":[");
    if (IsClipboardFormatAvailable(15) && OpenClipboard(IntPtr.Zero)) {
      try {
        IntPtr h = GetClipboardData(15);
        if (h != IntPtr.Zero) {
          uint n = DragQueryFile(h, 0xFFFFFFFF, null, 0);
          for (uint i = 0; i < n && i < 20; i++) {
            var b = new StringBuilder(1024);
            DragQueryFile(h, i, b, 1024);
            if (i > 0) sb.Append(',');
            sb.Append('"').Append(Esc(b.ToString())).Append('"');
          }
        }
      } finally { CloseClipboard(); }
    }
    return sb.Append("]}").ToString();
  }
  // Ctrl+V a la ventana de adelante (KEYEVENTF_KEYUP = 2).
  static void Paste() {
    keybd_event(0x11, 0, 0, UIntPtr.Zero); keybd_event(0x56, 0, 0, UIntPtr.Zero);
    keybd_event(0x56, 0, 2, UIntPtr.Zero); keybd_event(0x11, 0, 2, UIntPtr.Zero);
  }
  static string Esc(string s) {
    var b = new StringBuilder();
    foreach (char c in s) {
      if (c == '"' || c == '\\') { b.Append('\\'); b.Append(c); }
      else if (c < ' ') b.AppendFormat("\\u{0:x4}", (int)c);
      else b.Append(c);
    }
    return b.ToString();
  }
  static string Fg() {
    IntPtr h = GetForegroundWindow();
    var sb = new StringBuilder(512);
    GetWindowText(h, sb, 512);
    uint pid; GetWindowThreadProcessId(h, out pid);
    string name = "";
    try { name = Process.GetProcessById((int)pid).ProcessName; } catch { }
    bool full = false;
    RECT r;
    if (h != IntPtr.Zero && h != GetShellWindow() && h != GetDesktopWindow() && GetWindowRect(h, out r)) {
      var b = Screen.FromHandle(h).Bounds;
      full = r.Left <= b.Left && r.Top <= b.Top && r.Right >= b.Right && r.Bottom >= b.Bottom;
    }
    return "{\"app\":\"" + Esc(name) + "\",\"title\":\"" + Esc(sb.ToString()) + "\",\"full\":" + (full ? "true" : "false") + "}";
  }
  static void Main() {
    Console.OutputEncoding = new UTF8Encoding(false);
    Console.InputEncoding = new UTF8Encoding(false);
    Console.Out.WriteLine("{\"ready\":true}"); Console.Out.Flush();
    string line;
    while ((line = Console.In.ReadLine()) != null) {
      var m = Regex.Match(line, "\"id\"\\s*:\\s*(\\d+)");
      string id = m.Success ? m.Groups[1].Value : "0";
      try {
        string result;
        if (line.Contains("\"paste\"")) { Paste(); result = "true"; }
        else if (line.Contains("\"fg\"")) result = Fg();
        else if (line.Contains("\"files\"")) result = Files(line);
        else throw new Exception("cmd?");
        Console.Out.WriteLine("{\"id\":" + id + ",\"ok\":true,\"result\":" + result + "}");
      } catch (Exception e) {
        Console.Out.WriteLine("{\"id\":" + id + ",\"ok\":false,\"error\":\"" + Esc(e.Message) + "\"}");
      }
      Console.Out.Flush();
    }
  }
}
