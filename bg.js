(function () {
  var CODE = [
    "sub_1400A2C0 proc near",
    "  v3 = *(_QWORD *)(a1 + 8);",
    "  if ( !v3 )",
    "    return 0i64;",
    "  v5 = sub_14001B20(v3, a2);",
    "  LOBYTE(v6) = v5 != 0;",
    "  return v6;",
    "loc_401A20:",
    "  mov     rax, [rbp+8]",
    "  xor     ecx, ecx",
    "  test    eax, eax",
    "  jz      short loc_401A3C",
    "  call    sub_14002F10",
    "  lea     rdx, unk_1400A8",
    "  movzx   eax, byte ptr [rax]",
    "  add     rsp, 28h",
    "  retn",
    "db 0x67, 0x8B, 0x45",
    "int __fastcall sub_1400B7A0(",
    "        void *a1, unsigned int a2)",
    "{",
    "  __int64 v2; // rdi",
    "  if ( a2 > 0x40 )",
    "    sub_14006D00(a2);",
    "  return a2;",
    "}",
    "text:00000001400A2C0 ; CODE XREF",
    "  mov     [rsp+arg_0], rbx",
    "  push    rbp",
    "  sub     rsp, 20h"
  ];

  function bits(n) {
    var s = "";
    for (var i = 0; i < n; i++) s += Math.random() < 0.5 ? "0" : "1";
    return s;
  }

  var host = document.getElementById("codefall");
  if (!host) return;

  var count = window.innerWidth < 760 ? 6 : 12;

  for (var i = 0; i < count; i++) {
    var col = document.createElement("div");
    col.className = "col " + ["bits", "code", "mixed"][i % 3];
    col.style.left = (((i + 0.5) / count) * 100).toFixed(2) + "%";

    var strip = document.createElement("pre");
    strip.className = "strip";
    strip.style.animationDuration = (46 + Math.random() * 62).toFixed(1) + "s";
    strip.style.animationDelay = (-Math.random() * 52).toFixed(1) + "s";
    if (i % 2) strip.style.fontSize = "8px";

    var text = "";
    for (var j = 0; j < 55; j++) {
      var mode = i % 3;
      if (mode === 0) text += bits(38) + "\n";
      else if (mode === 1) text += CODE[(i * 7 + j) % CODE.length] + "\n";
      else text += (j % 2 ? bits(32) : CODE[(i * 5 + j) % CODE.length]) + "\n";
    }

    strip.textContent = text + text;
    col.appendChild(strip);
    host.appendChild(col);
  }
})();
