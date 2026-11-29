// Vault Protect — C++17 speed bumps · v1.0.0
// This is not uncrackable. It removes plaintext strings and rejects common
// debuggers. Pair it with a native packer and server-side license checks.
#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <string>

#ifdef _WIN32
#include <windows.h>
#endif

namespace vault::protect {

template <std::size_t N>
class obfuscated_string {
 public:
  constexpr explicit obfuscated_string(const char (&text)[N]) : data_{} {
    for (std::size_t i = 0; i < N; ++i) {
      data_[i] = static_cast<std::uint8_t>(text[i]) ^ key(i);
    }
  }

  std::string str() const {
    std::string out(N, '\0');
    for (std::size_t i = 0; i < N; ++i) {
      out[i] = static_cast<char>(data_[i] ^ key(i));
    }
    out.resize(N > 0 ? N - 1 : 0);
    return out;
  }

 private:
  static constexpr std::uint8_t key(std::size_t i) {
    return static_cast<std::uint8_t>(0xA7u + (i * 31u));
  }

  std::array<std::uint8_t, N> data_;
};

#define VAULT_STRING(text) (::vault::protect::obfuscated_string<sizeof(text)>(text).str())

inline bool debugger_present() {
#ifdef _WIN32
  if (::IsDebuggerPresent()) return true;

  BOOL remote = FALSE;
  if (::CheckRemoteDebuggerPresent(::GetCurrentProcess(), &remote) && remote) return true;

#if defined(_MSC_VER) && defined(_M_X64)
  struct peb_prefix {
    std::uint8_t reserved[2];
    std::uint8_t being_debugged;
  };
  const auto peb = reinterpret_cast<const peb_prefix*>(__readgsqword(0x60));
  if (peb && peb->being_debugged) return true;
#endif
#endif
  return false;
}

inline void guard() {
  if (debugger_present()) {
#ifdef _WIN32
    ::TerminateProcess(::GetCurrentProcess(), 0xC0000001u);
#else
    std::abort();
#endif
  }
}

inline void secure_zero(void* data, std::size_t size) {
#ifdef _WIN32
  ::SecureZeroMemory(data, size);
#else
  volatile unsigned char* p = static_cast<volatile unsigned char*>(data);
  while (size--) *p++ = 0;
#endif
}

}  // namespace vault::protect

#define VAULT_GUARD() (::vault::protect::guard())
