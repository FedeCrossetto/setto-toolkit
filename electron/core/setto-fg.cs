// Ayudante de Setto para Windows: habla JSON por líneas con la app (ver win-helper.ts).
// Lo compila scripts/before-pack.mjs al armar el instalador; en desarrollo, la primera vez que se usa.
using System; using System.Diagnostics; using System.Reflection; using System.Runtime.InteropServices; using System.Text; using System.Threading;
using System.Text.RegularExpressions; using System.Windows.Forms;
[assembly: AssemblyTitle("Ayudante de Setto")]
[assembly: AssemblyProduct("Setto")]
[assembly: AssemblyDescription("Lee las ventanas abiertas y los archivos copiados, y pega con Ctrl+V")]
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
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool on);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr p, uint access, out IntPtr t);
  [DllImport("advapi32.dll")] static extern bool GetTokenInformation(IntPtr t, int what, out int value, int size, out int used);
  // ¿El proceso corre como administrador? (TOKEN_QUERY = 8, TokenElevation = 20)
  static bool Elevated(IntPtr process) {
    IntPtr t; int on, used;
    if (!OpenProcessToken(process, 8, out t)) return Marshal.GetLastWin32Error() == 5;
    bool ok = GetTokenInformation(t, 20, out on, 4, out used);
    CloseHandle(t);
    return ok && on != 0;
  }
  [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr h; public uint m; public IntPtr w, l; public uint t; public int x, y; }
  [DllImport("user32.dll")] static extern bool PeekMessage(out MSG m, IntPtr h, uint min, uint max, uint remove);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  // Volver a la ventana donde estaba el usuario y esperar a que quede adelante de verdad. Windows sólo
  // deja cambiarla a quien comparte la entrada con la de adelante (AttachThreadInput, que necesita una
  // cola de mensajes: la crea PeekMessage) o recibió la última tecla (el toque de Alt).
  static bool Activate(IntPtr to) {
    if (!IsWindow(to)) return false;
    MSG msg; PeekMessage(out msg, IntPtr.Zero, 0, 0, 0);
    uint pid, me = GetCurrentThreadId();
    for (int i = 0; i < 25; i++) {
      IntPtr now = GetForegroundWindow();
      if (now == to) { if (i > 0) Thread.Sleep(40); return true; }
      if (i % 3 == 0) {
        uint other = now == IntPtr.Zero ? 0 : GetWindowThreadProcessId(now, out pid);
        bool joined = other != 0 && other != me && AttachThreadInput(me, other, true);
        if (i >= 6) { keybd_event(0x12, 0x38, 0, UIntPtr.Zero); keybd_event(0x12, 0x38, 2, UIntPtr.Zero); }
        BringWindowToTop(to); SetForegroundWindow(to);
        if (joined) AttachThreadInput(me, other, false);
      }
      Thread.Sleep(20);
    }
    return GetForegroundWindow() == to;
  }
  // Ctrl+V (KEYEVENTF_KEYUP = 2). Con "to", primero vuelve a esa ventana. Devuelve "ok", "lost" (no se
  // pudo volver) o "admin" (Windows descarta las teclas que se le mandan a un programa elevado).
  static string Paste(string line) {
    var m = Regex.Match(line, "\"to\"\\s*:\\s*(\\d+)");
    IntPtr to = m.Success ? new IntPtr(long.Parse(m.Groups[1].Value)) : IntPtr.Zero;
    if (m.Success && !Activate(to)) return "\"lost\"";
    uint pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid);
    IntPtr p = OpenProcess(0x1000, false, pid);
    if (p != IntPtr.Zero) {
      bool admin = Elevated(p) && !Elevated(GetCurrentProcess());
      CloseHandle(p);
      if (admin) return "\"admin\"";
    }
    // Con Shift, Alt o Windows todavía apretadas no sería Ctrl+V: esperar a que las suelte.
    for (int i = 0; i < 40 && (GetAsyncKeyState(0x10) < 0 || GetAsyncKeyState(0x12) < 0 || GetAsyncKeyState(0x5B) < 0); i++) Thread.Sleep(20);
    // Última mirada: si otra ventana se metió en el medio, volver una vez más.
    if (m.Success && GetForegroundWindow() != to && !Activate(to)) return "\"lost\"";
    // Con código de tecla físico (0x1D, 0x2F): algunas consolas y escritorios remotos ignoran las que no lo traen.
    keybd_event(0x11, 0x1D, 0, UIntPtr.Zero); keybd_event(0x56, 0x2F, 0, UIntPtr.Zero);
    keybd_event(0x56, 0x2F, 2, UIntPtr.Zero); keybd_event(0x11, 0x1D, 2, UIntPtr.Zero);
    return "\"ok\"";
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
    return "{\"app\":\"" + Esc(name) + "\",\"title\":\"" + Esc(sb.ToString()) + "\",\"full\":" + (full ? "true" : "false") + ",\"hwnd\":" + h.ToInt64() + "}";
  }
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern bool GetLayeredWindowAttributes(IntPtr h, out uint key, out byte alpha, out uint flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int what, out RECT r, int size);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int what, out int v, int size);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr p, int flags, StringBuilder s, ref int n);
  static string ProcessNameOf(IntPtr h) {
    uint pid; GetWindowThreadProcessId(h, out pid);
    IntPtr p = OpenProcess(0x1000, false, pid);
    if (p == IntPtr.Zero) return "";
    var b = new StringBuilder(1024); int n = 1024;
    bool ok = QueryFullProcessImageName(p, 0, b, ref n);
    CloseHandle(p);
    return ok ? System.IO.Path.GetFileNameWithoutExtension(b.ToString()) : "";
  }
  // Ventanas a la vista, de adelante hacia atrás, para elegir una al recortar la pantalla. Sin las
  // minimizadas, las de otro escritorio (DWMWA_CLOAKED = 14), el fondo ni las capas que dejan pasar
  // el mouse o son invisibles. El borde (DWMWA_EXTENDED_FRAME_BOUNDS = 9) no incluye la sombra.
  static string Windows() {
    var sb = new StringBuilder("["); int count = 0;
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h) || IsIconic(h) || h == GetShellWindow()) return true;
      int style = GetWindowLong(h, -20), cloaked; uint key, flags; byte alpha; RECT r;
      if ((style & 0x20) != 0) return true;
      if ((style & 0x80000) != 0 && GetLayeredWindowAttributes(h, out key, out alpha, out flags) && (flags & 2) != 0 && alpha == 0) return true;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      if (DwmGetWindowAttribute(h, 9, out r, 16) != 0 && !GetWindowRect(h, out r)) return true;
      if (r.Right - r.Left < 40 || r.Bottom - r.Top < 24) return true;
      var t = new StringBuilder(512); GetClassName(h, t, 512);
      if (t.ToString() == "WorkerW" || t.ToString() == "Progman") return true;
      t.Length = 0; GetWindowText(h, t, 512);
      if (count++ > 0) sb.Append(',');
      sb.Append("{\"app\":\"" + Esc(ProcessNameOf(h)) + "\",\"title\":\"" + Esc(t.ToString()) + "\",\"x\":" + r.Left + ",\"y\":" + r.Top + ",\"w\":" + (r.Right - r.Left) + ",\"h\":" + (r.Bottom - r.Top) + "}");
      return count < 80;
    }, IntPtr.Zero);
    return sb.Append("]").ToString();
  }
  static string Focus(string line) {
    var m = Regex.Match(line, "\"to\"\\s*:\\s*(\\d+)");
    return m.Success && Activate(new IntPtr(long.Parse(m.Groups[1].Value))) ? "true" : "false";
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
        if (line.Contains("\"paste\"")) result = Paste(line);
        else if (line.Contains("\"fg\"")) result = Fg();
        else if (line.Contains("\"files\"")) result = Files(line);
        else if (line.Contains("\"windows\"")) result = Windows();
        else if (line.Contains("\"focus\"")) result = Focus(line);
        else throw new Exception("cmd?");
        Console.Out.WriteLine("{\"id\":" + id + ",\"ok\":true,\"result\":" + result + "}");
      } catch (Exception e) {
        Console.Out.WriteLine("{\"id\":" + id + ",\"ok\":false,\"error\":\"" + Esc(e.Message) + "\"}");
      }
      Console.Out.Flush();
    }
  }
}
