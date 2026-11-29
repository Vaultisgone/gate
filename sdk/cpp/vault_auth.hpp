// Vault Auth SDK — C++17 single header · v1.0.0
// Requires libcurl and nlohmann/json.
// Keep the gt_live_ key in the app; never ship a service-role key.
#pragma once

#include <curl/curl.h>
#include <nlohmann/json.hpp>

#include <algorithm>
#include <cctype>
#include <mutex>
#include <stdexcept>
#include <string>
#include <utility>

namespace vault_auth {

inline constexpr const char* version = "1.0.0";

struct result {
  bool ok = false;
  long status = 0;
  std::string error;
  std::string message;
  std::string retry_after;
  nlohmann::json license = nullptr;
  nlohmann::json activation = nullptr;
  nlohmann::json raw = nullptr;
};

class client {
 public:
  client(std::string base_url, std::string api_key, std::string hwid, long timeout_ms = 15000)
      : base_url_(std::move(base_url)), api_key_(std::move(api_key)), hwid_(std::move(hwid)), timeout_ms_(timeout_ms) {
    while (!base_url_.empty() && base_url_.back() == '/') base_url_.pop_back();

    const bool https = base_url_.rfind("https://", 0) == 0;
    const bool local_http = base_url_.rfind("http://localhost", 0) == 0 || base_url_.rfind("http://127.0.0.1", 0) == 0;
    if (!https && !local_http) {
      throw std::invalid_argument("VaultAuth: base_url must use HTTPS (HTTP is allowed only on localhost)");
    }
    if (api_key_.rfind("gt_live_", 0) != 0) {
      throw std::invalid_argument("VaultAuth: api_key must be a gt_live_ key");
    }
    if (hwid_.empty() || hwid_.size() > 200) {
      throw std::invalid_argument("VaultAuth: hwid must be 1-200 characters");
    }
    if (timeout_ms_ <= 0) timeout_ms_ = 15000;
  }

  result activate(const std::string& license_key) const { return post("activate", license_key); }
  result validate(const std::string& license_key) const { return post("validate", license_key); }
  result deactivate(const std::string& license_key) const { return post("deactivate", license_key); }

 private:
  static void ensure_global() {
    static std::once_flag once;
    std::call_once(once, [] { curl_global_init(CURL_GLOBAL_DEFAULT); });
  }

  static size_t write_body(char* ptr, size_t size, size_t count, void* out) {
    static_cast<std::string*>(out)->append(ptr, size * count);
    return size * count;
  }

  static size_t write_header(char* ptr, size_t size, size_t count, void* out) {
    static_cast<std::string*>(out)->append(ptr, size * count);
    return size * count;
  }

  static std::string lower(std::string value) {
    std::transform(value.begin(), value.end(), value.begin(), [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
    return value;
  }

  result post(const std::string& action, const std::string& license_key) const {
    result out;
    if (license_key.empty()) {
      out.error = "missing_license";
      out.message = "A license key is required.";
      return out;
    }

    ensure_global();
    CURL* curl = curl_easy_init();
    if (!curl) {
      out.error = "network_error";
      out.message = "Could not initialize the HTTP client.";
      return out;
    }

    const std::string url = base_url_ + "/license/" + action;
    const std::string body = nlohmann::json{{"key", license_key}, {"hwid", hwid_}}.dump();
    const std::string auth = "Authorization: Bearer " + api_key_;
    const std::string sdk = "x-vault-sdk: cpp/" + std::string(version);
    curl_slist* headers = nullptr;
    headers = curl_slist_append(headers, auth.c_str());
    headers = curl_slist_append(headers, "Content-Type: application/json");
    headers = curl_slist_append(headers, sdk.c_str());

    std::string response_body;
    std::string response_headers;
    curl_easy_setopt(curl, CURLOPT_URL, url.c_str());
    curl_easy_setopt(curl, CURLOPT_POST, 1L);
    curl_easy_setopt(curl, CURLOPT_POSTFIELDS, body.c_str());
    curl_easy_setopt(curl, CURLOPT_POSTFIELDSIZE, static_cast<long>(body.size()));
    curl_easy_setopt(curl, CURLOPT_HTTPHEADER, headers);
    curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, write_body);
    curl_easy_setopt(curl, CURLOPT_WRITEDATA, &response_body);
    curl_easy_setopt(curl, CURLOPT_HEADERFUNCTION, write_header);
    curl_easy_setopt(curl, CURLOPT_HEADERDATA, &response_headers);
    curl_easy_setopt(curl, CURLOPT_TIMEOUT_MS, timeout_ms_);
    curl_easy_setopt(curl, CURLOPT_NOSIGNAL, 1L);

    const CURLcode code = curl_easy_perform(curl);
    long status = 0;
    curl_easy_getinfo(curl, CURLINFO_RESPONSE_CODE, &status);
    curl_slist_free_all(headers);
    curl_easy_cleanup(curl);

    if (code != CURLE_OK) {
      out.error = "network_error";
      out.message = "Could not reach the license server.";
      return out;
    }

    out.status = status;
    try {
      out.raw = nlohmann::json::parse(response_body);
    } catch (...) {
      out.raw = nullptr;
    }

    const std::string lower_headers = lower(response_headers);
    const std::string marker = "retry-after:";
    const auto retry_at = lower_headers.find(marker);
    if (retry_at != std::string::npos) {
      auto start = retry_at + marker.size();
      while (start < lower_headers.size() && (lower_headers[start] == ' ' || lower_headers[start] == '\t')) ++start;
      auto end = lower_headers.find("\r\n", start);
      if (end == std::string::npos) end = lower_headers.find('\n', start);
      out.retry_after = response_headers.substr(start, end == std::string::npos ? std::string::npos : end - start);
    }

    if (status < 200 || status >= 300) {
      if (out.raw.is_object() && out.raw.contains("error") && out.raw["error"].is_string()) {
        out.error = out.raw["error"].get<std::string>();
      } else {
        out.error = "http_" + std::to_string(status);
      }
      out.message = out.error;
      return out;
    }

    out.ok = true;
    if (out.raw.is_object()) {
      if (out.raw.contains("license")) out.license = out.raw["license"];
      if (out.raw.contains("activation")) out.activation = out.raw["activation"];
    }
    return out;
  }

  std::string base_url_;
  std::string api_key_;
  std::string hwid_;
  long timeout_ms_;
};

}  // namespace vault_auth
