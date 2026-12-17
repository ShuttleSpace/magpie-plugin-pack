# Windows 原生流式语音识别守护进程（System.Speech.Recognition，零下载离线可用）
# 由 lib/voice/sapi-recognizer.mjs 通过 powershell.exe -EncodedCommand 启动。
# 环境变量：
#   MAGPIE_ASR_LANGUAGE: ISO 639-1（如 zh / en / auto）
#   MAGPIE_ASR_CULTURE:  优先区域（如 zh-CN），留空跟随系统显示语言
#   MAGPIE_ASR_TIMEOUT_MS: 单句结句识别超时（默认 20000ms）
#
# 行协议：
#   stdin:  B <id> | A <base64_pcm16_16khz_mono> | E
#   stdout: {"ready":true,"culture":"zh-CN","name":"..."} 或 {"fatal":"..."}
#           {"id":1,"partial":"..."} / {"id":1,"text":"..."} / {"id":1,"error":"..."}
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try {
  Add-Type -AssemblyName System.Speech
  Add-Type -ReferencedAssemblies System.Speech -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading;
using System.Speech.AudioFormat;
using System.Speech.Recognition;

public class MagpieAudioFeed : Stream {
  readonly Queue<byte[]> queue = new Queue<byte[]>();
  byte[] cur; int at; int avail; bool ended;

  public void Add(byte[] b) { lock (queue) { queue.Enqueue(b); avail += b.Length; Monitor.PulseAll(queue); } }
  public void End() { lock (queue) { ended = true; Monitor.PulseAll(queue); } }

  public override int Read(byte[] buf, int off, int n) {
    if (n == 0) return 0;
    lock (queue) {
      while (!ended && avail < n) Monitor.Wait(queue);
      int got = 0;
      while (got < n) {
        if (cur == null || at >= cur.Length) { if (queue.Count == 0) break; cur = queue.Dequeue(); at = 0; }
        int k = Math.Min(n - got, cur.Length - at);
        Array.Copy(cur, at, buf, off + got, k);
        at += k; got += k; avail -= k;
      }
      return got;
    }
  }
  public override bool CanRead { get { return true; } }
  public override bool CanSeek { get { return false; } }
  public override bool CanWrite { get { return false; } }
  public override long Length { get { return int.MaxValue; } }
  public override long Position { get { return 0; } set { } }
  public override void Flush() { }
  public override long Seek(long o, SeekOrigin s) { return 0; }
  public override void SetLength(long v) { }
  public override void Write(byte[] b, int o, int c) { }
}

public static class MagpieSapi {
  static SpeechRecognitionEngine engine;
  static readonly object outLock = new object();
  static readonly SpeechAudioFormatInfo format = new SpeechAudioFormatInfo(16000, AudioBitsPerSample.Sixteen, AudioChannel.Mono);
  static MagpieAudioFeed feed;
  static string id = "";
  static readonly StringBuilder settled = new StringBuilder();
  static readonly ManualResetEvent idle = new ManualResetEvent(true);
  static Timer overdue;
  static bool timedOut;

  public static string JsonField(string key, string value) {
    var sb = new StringBuilder("\"" + key + "\":\"");
    foreach (char c in value ?? "") {
      if (c == '"' || c == '\\') sb.Append('\\').Append(c);
      else if (c < 32 || c > 126) sb.AppendFormat("\\u{0:x4}", (int)c);
      else sb.Append(c);
    }
    return sb.Append('"').ToString();
  }

  static void Emit(string line) { lock (outLock) { Console.Out.WriteLine(line); Console.Out.Flush(); } }

  public static string Open(string language, string culture) {
    RecognizerInfo pick = null;
    var prefer = string.IsNullOrEmpty(culture) ? CultureInfo.CurrentUICulture.Name : culture;
    foreach (var r in SpeechRecognitionEngine.InstalledRecognizers()) {
      bool fits = language == "auto" || string.Equals(r.Culture.TwoLetterISOLanguageName, language, StringComparison.OrdinalIgnoreCase);
      if (!fits) continue;
      if (pick == null || string.Equals(r.Culture.Name, prefer, StringComparison.OrdinalIgnoreCase)) pick = r;
    }
    if (pick == null) return null;
    engine = new SpeechRecognitionEngine(pick);
    engine.LoadGrammar(new DictationGrammar());
    engine.SpeechHypothesized += (s, e) => {
      lock (settled) Emit("{\"id\":" + id + "," + JsonField("partial", settled + e.Result.Text) + "}");
    };
    engine.SpeechRecognized += (s, e) => {
      lock (settled) { settled.Append(e.Result.Text); Emit("{\"id\":" + id + "," + JsonField("partial", settled.ToString()) + "}"); }
    };
    engine.RecognizeCompleted += (s, e) => {
      if (overdue != null) overdue.Dispose();
      overdue = null;
      lock (settled) {
        if (timedOut) Emit("{\"id\":" + id + "," + JsonField("error", "timeout") + "}");
        else if (e.Error != null) Emit("{\"id\":" + id + "," + JsonField("error", e.Error.Message) + "}");
        else Emit("{\"id\":" + id + "," + JsonField("text", settled.ToString()) + "}");
      }
      idle.Set();
    };
    return "{\"ready\":true," + JsonField("culture", pick.Culture.Name) + "," + JsonField("name", pick.Description) + "}";
  }

  public static void Serve(int timeoutMs) {
    string line;
    while ((line = Console.In.ReadLine()) != null) {
      if (line.Length == 0) continue;
      try {
        if (line[0] == 'A' && feed != null) feed.Add(Convert.FromBase64String(line.Substring(2)));
        else if (line[0] == 'B') Begin(line.Substring(2).Trim(), timeoutMs);
        else if (line[0] == 'E' && feed != null) End(timeoutMs);
      } catch (Exception err) {
        Emit("{\"id\":" + (id == "" ? "0" : id) + "," + JsonField("error", err.Message) + "}");
      }
    }
  }

  static void Begin(string next, int timeoutMs) {
    if (!idle.WaitOne(timeoutMs)) { engine.RecognizeAsyncCancel(); idle.WaitOne(2000); }
    lock (settled) { settled.Clear(); id = next; timedOut = false; }
    feed = new MagpieAudioFeed();
    engine.SetInputToAudioStream(feed, format);
    idle.Reset();
    engine.RecognizeAsync(RecognizeMode.Multiple);
  }

  static void End(int timeoutMs) {
    feed.End();
    feed = null;
    overdue = new Timer((_) => { timedOut = true; engine.RecognizeAsyncCancel(); }, null, timeoutMs, Timeout.Infinite);
  }
}
'@
} catch {
  [Console]::Out.WriteLine('{"fatal":"system-speech"}')
  exit 1
}

$language = if ($env:MAGPIE_ASR_LANGUAGE) { $env:MAGPIE_ASR_LANGUAGE } else { 'auto' }
$culture = if ($env:MAGPIE_ASR_CULTURE) { $env:MAGPIE_ASR_CULTURE } else { '' }
$timeout = if ($env:MAGPIE_ASR_TIMEOUT_MS) { [int]$env:MAGPIE_ASR_TIMEOUT_MS } else { 20000 }
$ready = $null
try { $ready = [MagpieSapi]::Open($language, $culture) } catch { $ready = '{' + [MagpieSapi]::JsonField('fatal', $_.Exception.Message) + '}' }
if (-not $ready) { $ready = '{"fatal":"no-recognizer"}' }
[Console]::Out.WriteLine($ready)
[Console]::Out.Flush()
if ($ready -notlike '{"ready"*') { exit 1 }
[MagpieSapi]::Serve($timeout)
