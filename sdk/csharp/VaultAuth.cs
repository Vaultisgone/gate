// Vault Auth SDK — C# / .NET 6+ · v1.0.0
// No external packages. Keep the gt_live_ key in the app, never a service-role key.
#nullable enable
using System;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace VaultAuth;

public sealed record VaultLicense(
    string? Plan,
    string? Email,
    int MaxActivations,
    DateTimeOffset? ExpiresAt);

public sealed class VaultResult
{
    public bool Ok { get; init; }
    public int Status { get; init; }
    public string? Error { get; init; }
    public string? Message { get; init; }
    public string? RetryAfter { get; init; }
    public VaultLicense? License { get; init; }
    public JsonElement? Activation { get; init; }
    public JsonElement? Raw { get; init; }
}

public sealed class VaultAuthClient : IDisposable
{
    public const string Version = "1.0.0";
    private readonly HttpClient _http;
    private readonly bool _ownsHttp;
    private readonly string _baseUrl;
    private readonly string _apiKey;
    private readonly string _hwid;

    public VaultAuthClient(string baseUrl, string apiKey, string hwid, HttpClient? http = null, TimeSpan? timeout = null)
    {
        var uri = new Uri(baseUrl, UriKind.Absolute);
        var local = uri.Host is "localhost" or "127.0.0.1" or "::1";
        if (uri.Scheme != Uri.UriSchemeHttps && !(uri.Scheme == Uri.UriSchemeHttp && local))
            throw new ArgumentException("baseUrl must use HTTPS (HTTP is allowed only on localhost).", nameof(baseUrl));
        if (!apiKey.StartsWith("gt_live_", StringComparison.Ordinal))
            throw new ArgumentException("apiKey must be a gt_live_ key.", nameof(apiKey));
        hwid = hwid.Trim();
        if (hwid.Length is < 1 or > 200)
            throw new ArgumentException("hwid must be 1-200 characters.", nameof(hwid));

        _baseUrl = baseUrl.TrimEnd('/');
        _apiKey = apiKey;
        _hwid = hwid;
        _http = http ?? new HttpClient();
        _ownsHttp = http is null;
        _http.Timeout = timeout ?? TimeSpan.FromSeconds(15);
    }

    public Task<VaultResult> ActivateAsync(string licenseKey, CancellationToken cancellationToken = default) =>
        PostAsync("activate", licenseKey, cancellationToken);

    public Task<VaultResult> ValidateAsync(string licenseKey, CancellationToken cancellationToken = default) =>
        PostAsync("validate", licenseKey, cancellationToken);

    public Task<VaultResult> DeactivateAsync(string licenseKey, CancellationToken cancellationToken = default) =>
        PostAsync("deactivate", licenseKey, cancellationToken);

    private async Task<VaultResult> PostAsync(string action, string licenseKey, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(licenseKey))
            return new VaultResult { Ok = false, Status = 0, Error = "missing_license", Message = "A license key is required." };

        using var request = new HttpRequestMessage(HttpMethod.Post, $"{_baseUrl}/license/{action}");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _apiKey);
        request.Headers.TryAddWithoutValidation("x-vault-sdk", $"csharp/{Version}");
        request.Content = new StringContent(
            JsonSerializer.Serialize(new { key = licenseKey.Trim(), hwid = _hwid }),
            Encoding.UTF8,
            "application/json");

        try
        {
            using var response = await _http.SendAsync(request, cancellationToken).ConfigureAwait(false);
            var body = await response.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);

            JsonElement? raw = null;
            try
            {
                using var document = JsonDocument.Parse(body);
                raw = document.RootElement.Clone();
            }
            catch (JsonException) { /* non-JSON body */ }

            var status = (int)response.StatusCode;
            if (!response.IsSuccessStatusCode)
            {
                var error = raw is { } value && value.TryGetProperty("error", out var code)
                    ? code.GetString()
                    : $"http_{status}";
                var retry = response.Headers.RetryAfter?.Delta?.TotalSeconds.ToString();
                return new VaultResult
                {
                    Ok = false,
                    Status = status,
                    Error = error,
                    Message = error,
                    RetryAfter = retry,
                    Raw = raw,
                };
            }

            VaultLicense? license = null;
            JsonElement? activation = null;
            if (raw is { } root)
            {
                if (root.TryGetProperty("license", out var lic))
                {
                    var max = lic.TryGetProperty("max_activations", out var maxValue) && maxValue.TryGetInt32(out var parsedMax)
                        ? parsedMax
                        : 0;
                    DateTimeOffset? expires = null;
                    if (lic.TryGetProperty("expires_at", out var expiry) &&
                        DateTimeOffset.TryParse(expiry.GetString(), out var parsedExpiry))
                        expires = parsedExpiry;
                    license = new VaultLicense(
                        lic.TryGetProperty("plan", out var plan) ? plan.GetString() : null,
                        lic.TryGetProperty("email", out var email) ? email.GetString() : null,
                        max,
                        expires);
                }
                if (root.TryGetProperty("activation", out var act))
                    activation = act.Clone();
            }

            return new VaultResult
            {
                Ok = true,
                Status = status,
                License = license,
                Activation = activation,
                Raw = raw,
            };
        }
        catch (OperationCanceledException)
        {
            return new VaultResult { Ok = false, Status = 0, Error = "timeout", Message = "The license server timed out." };
        }
        catch (HttpRequestException)
        {
            return new VaultResult { Ok = false, Status = 0, Error = "network_error", Message = "Could not reach the license server." };
        }
    }

    public void Dispose()
    {
        if (_ownsHttp) _http.Dispose();
    }
}
