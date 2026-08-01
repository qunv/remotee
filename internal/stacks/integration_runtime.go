package stacks

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

func (s *Service) integrationCredentials(item IntegrationProfile) (map[string]string, error) {
	credentials := map[string]string{}
	if len(item.CredentialsCipher) == 0 {
		return credentials, nil
	}
	data, err := s.box.Decrypt(item.CredentialsCipher)
	if err != nil {
		return nil, fmt.Errorf("decrypt %s integration credentials: %w", item.Kind, err)
	}
	if err := json.Unmarshal(data, &credentials); err != nil {
		return nil, fmt.Errorf("decode %s integration credentials: %w", item.Kind, err)
	}
	return credentials, nil
}

func (s *Service) stackIntegrationProfile(ctx context.Context, stackID, profileID int64, kinds ...string) (IntegrationProfile, error) {
	if profileID <= 0 {
		return IntegrationProfile{}, fmt.Errorf("integration profile is not configured")
	}
	stack, ok, err := s.repository.Find(ctx, stackID)
	if err != nil {
		return IntegrationProfile{}, err
	}
	if !ok {
		return IntegrationProfile{}, fmt.Errorf("stack no longer exists")
	}
	item, ok, err := s.repository.IntegrationProfile(ctx, profileID)
	if err != nil {
		return IntegrationProfile{}, err
	}
	if !ok || item.ProjectID != stack.ProjectID || !item.Enabled {
		return IntegrationProfile{}, fmt.Errorf("integration profile is unavailable for this stack")
	}
	for _, kind := range kinds {
		if item.Kind == kind {
			return item, nil
		}
	}
	return IntegrationProfile{}, fmt.Errorf("integration profile kind %q is not valid for this operation", item.Kind)
}

func (s *Service) gitAccessToken(ctx context.Context, source GitSource) (string, string, error) {
	if source.GitProfileID == 0 {
		return "", "", nil
	}
	profile, err := s.stackIntegrationProfile(ctx, source.StackID, source.GitProfileID, "github", "gitlab")
	if err != nil {
		return "", "", err
	}
	credentials, err := s.integrationCredentials(profile)
	if err != nil {
		return "", "", err
	}
	repositoryURL, err := url.Parse(source.RepositoryURL)
	if err != nil {
		return "", "", err
	}
	baseURL, err := url.Parse(integrationString(profile.Config, "baseUrl"))
	if err != nil || !strings.EqualFold(repositoryURL.Hostname(), baseURL.Hostname()) {
		return "", "", fmt.Errorf("Git provider host does not match repository host")
	}
	if token := strings.TrimSpace(credentials["accessToken"]); token != "" {
		username := "oauth2"
		if profile.Kind == "github" {
			username = "x-access-token"
		}
		return username, token, nil
	}
	if profile.Kind != "github" {
		return "", "", fmt.Errorf("GitLab profile is not connected")
	}
	installationID := integrationString(profile.Config, "installationId")
	appID := integrationString(profile.Config, "appId")
	privateKey := credentials["privateKey"]
	if installationID == "" || appID == "" || privateKey == "" {
		return "", "", fmt.Errorf("GitHub App profile is not connected")
	}
	token, err := s.githubInstallationToken(ctx, profile, appID, installationID, privateKey)
	if err != nil {
		return "", "", err
	}
	return "x-access-token", token, nil
}

func (s *Service) githubInstallationToken(ctx context.Context, profile IntegrationProfile, appID, installationID, privateKey string) (string, error) {
	jwt, err := signGitHubAppJWT(appID, privateKey, time.Now().UTC())
	if err != nil {
		return "", err
	}
	apiBase := strings.TrimRight(integrationString(profile.Config, "apiBaseUrl"), "/")
	if apiBase == "" {
		apiBase = "https://api.github.com"
	}
	if err := validateAutomationURL(apiBase, false); err != nil {
		return "", fmt.Errorf("invalid GitHub API base URL: %w", err)
	}
	if _, err := strconv.ParseInt(installationID, 10, 64); err != nil {
		return "", fmt.Errorf("invalid GitHub installation ID")
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost,
		apiBase+"/app/installations/"+url.PathEscape(installationID)+"/access_tokens", nil)
	if err != nil {
		return "", err
	}
	request.Header.Set("Authorization", "Bearer "+jwt)
	request.Header.Set("Accept", "application/vnd.github+json")
	request.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	response, err := s.httpClient.Do(request)
	if err != nil {
		return "", fmt.Errorf("request GitHub installation token: %w", err)
	}
	defer response.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(response.Body, 1<<20))
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return "", fmt.Errorf("GitHub installation token returned HTTP %d: %s", response.StatusCode, strings.TrimSpace(string(body)))
	}
	var result struct {
		Token string `json:"token"`
	}
	if json.Unmarshal(body, &result) != nil || result.Token == "" {
		return "", fmt.Errorf("GitHub installation token response is invalid")
	}
	return result.Token, nil
}

func signGitHubAppJWT(appID, privateKey string, now time.Time) (string, error) {
	block, _ := pem.Decode([]byte(privateKey))
	if block == nil {
		return "", fmt.Errorf("GitHub private key is not PEM encoded")
	}
	var key *rsa.PrivateKey
	if parsed, err := x509.ParsePKCS1PrivateKey(block.Bytes); err == nil {
		key = parsed
	} else if parsed, err := x509.ParsePKCS8PrivateKey(block.Bytes); err == nil {
		var ok bool
		key, ok = parsed.(*rsa.PrivateKey)
		if !ok {
			return "", fmt.Errorf("GitHub private key is not RSA")
		}
	} else {
		return "", fmt.Errorf("GitHub private key cannot be parsed")
	}
	header, _ := json.Marshal(map[string]string{"alg": "RS256", "typ": "JWT"})
	payload, _ := json.Marshal(map[string]any{
		"iat": now.Add(-30 * time.Second).Unix(), "exp": now.Add(9 * time.Minute).Unix(), "iss": appID,
	})
	encoded := base64.RawURLEncoding.EncodeToString(header) + "." + base64.RawURLEncoding.EncodeToString(payload)
	digest := sha256.Sum256([]byte(encoded))
	signature, err := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, digest[:])
	if err != nil {
		return "", err
	}
	return encoded + "." + base64.RawURLEncoding.EncodeToString(signature), nil
}

func (s *Service) registryCredential(ctx context.Context, source GitSource) (username, password, serverAddress string, configured bool, err error) {
	if source.RegistryProfileID > 0 {
		profile, profileErr := s.stackIntegrationProfile(ctx, source.StackID, source.RegistryProfileID, "registry")
		if profileErr != nil {
			return "", "", "", false, profileErr
		}
		credentials, credentialErr := s.integrationCredentials(profile)
		if credentialErr != nil {
			return "", "", "", false, credentialErr
		}
		username = strings.TrimSpace(credentials["username"])
		password = firstNonEmpty(credentials["token"], credentials["password"])
		serverAddress = integrationString(profile.Config, "endpoint")
		if username == "" && credentials["token"] != "" {
			username = "oauth2"
		}
		if password == "" || serverAddress == "" {
			return "", "", "", false, fmt.Errorf("registry profile credentials are incomplete")
		}
		return username, password, serverAddress, true, nil
	}
	if source.RegistryUsername == "" {
		return "", "", "", false, nil
	}
	secret, err := s.box.Decrypt(source.RegistryPasswordCipher)
	if err != nil {
		return "", "", "", false, fmt.Errorf("decrypt registry credential: %w", err)
	}
	return source.RegistryUsername, string(secret), registryServerAddress(source.ImageRepository), true, nil
}

func (s *Service) profileBackupDestination(ctx context.Context, schedule BackupSchedule) (BackupDestination, error) {
	if schedule.StorageProfileID == 0 {
		return s.decryptInlineBackupDestination(schedule)
	}
	profile, err := s.stackIntegrationProfile(ctx, schedule.StackID, schedule.StorageProfileID, "s3")
	if err != nil {
		return BackupDestination{}, err
	}
	credentials, err := s.integrationCredentials(profile)
	if err != nil {
		return BackupDestination{}, err
	}
	destination := BackupDestination{
		Endpoint: integrationString(profile.Config, "endpoint"), Bucket: integrationString(profile.Config, "bucket"),
		Region: integrationString(profile.Config, "region"), Prefix: integrationString(profile.Config, "prefix"),
		AccessKey: credentials["accessKey"], SecretKey: credentials["secretKey"],
	}
	if value, ok := profile.Config["forcePathStyle"].(bool); ok {
		destination.ForcePathStyle = value
	}
	if destination.Endpoint == "" || destination.Bucket == "" || destination.AccessKey == "" || destination.SecretKey == "" {
		return BackupDestination{}, fmt.Errorf("S3 profile is incomplete")
	}
	return destination, nil
}
