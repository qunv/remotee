package stacks

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"sort"
	"strings"
	"time"
)

func (s *Service) uploadS3Object(ctx context.Context, destination BackupDestination, objectKey, filePath, checksum string) error {
	file, err := os.Open(filePath)
	if err != nil {
		return err
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		return err
	}
	requestURL, err := s3ObjectURL(destination, objectKey)
	if err != nil {
		return err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPut, requestURL, file)
	if err != nil {
		return err
	}
	request.ContentLength = info.Size()
	request.Header.Set("Content-Type", "application/octet-stream")
	request.Header.Set("X-Amz-Content-Sha256", checksum)
	signS3Request(request, destination, checksum, time.Now().UTC())
	response, err := s.httpClient.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(response.Body, automationHTTPBodyLimit))
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return fmt.Errorf("S3 upload returned HTTP %d: %s", response.StatusCode, strings.TrimSpace(string(body)))
	}
	return nil
}

func (s *Service) downloadS3Object(ctx context.Context, destination BackupDestination, objectKey, targetPath string, expectedSize int64) error {
	if expectedSize <= 0 {
		return fmt.Errorf("backup artifact has an invalid expected size")
	}
	requestURL, err := s3ObjectURL(destination, objectKey)
	if err != nil {
		return err
	}
	emptyHash := sha256.Sum256(nil)
	checksum := hex.EncodeToString(emptyHash[:])
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, requestURL, nil)
	if err != nil {
		return err
	}
	request.Header.Set("X-Amz-Content-Sha256", checksum)
	signS3Request(request, destination, checksum, time.Now().UTC())
	response, err := s.httpClient.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(response.Body, automationHTTPBodyLimit))
		return fmt.Errorf("S3 download returned HTTP %d: %s", response.StatusCode, strings.TrimSpace(string(body)))
	}
	temporaryPath := targetPath + ".part"
	file, err := os.OpenFile(temporaryPath, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	written, copyErr := io.Copy(file, io.LimitReader(response.Body, expectedSize+1))
	syncErr := file.Sync()
	closeErr := file.Close()
	if copyErr != nil || syncErr != nil || closeErr != nil || written != expectedSize {
		_ = os.Remove(temporaryPath)
		switch {
		case copyErr != nil:
			return copyErr
		case syncErr != nil:
			return syncErr
		case closeErr != nil:
			return closeErr
		default:
			return fmt.Errorf("S3 artifact size mismatch: expected %d, got %d", expectedSize, written)
		}
	}
	if err := os.Rename(temporaryPath, targetPath); err != nil {
		_ = os.Remove(temporaryPath)
		return err
	}
	return nil
}

func (s *Service) deleteS3Object(ctx context.Context, destination BackupDestination, objectKey string) error {
	requestURL, err := s3ObjectURL(destination, objectKey)
	if err != nil {
		return err
	}
	emptyHash := sha256.Sum256(nil)
	checksum := hex.EncodeToString(emptyHash[:])
	request, err := http.NewRequestWithContext(ctx, http.MethodDelete, requestURL, nil)
	if err != nil {
		return err
	}
	request.Header.Set("X-Amz-Content-Sha256", checksum)
	signS3Request(request, destination, checksum, time.Now().UTC())
	response, err := s.httpClient.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(response.Body, automationHTTPBodyLimit))
	if response.StatusCode != http.StatusNoContent && (response.StatusCode < 200 || response.StatusCode >= 300) {
		return fmt.Errorf("S3 delete returned HTTP %d: %s", response.StatusCode, strings.TrimSpace(string(body)))
	}
	return nil
}

func s3ObjectURL(destination BackupDestination, objectKey string) (string, error) {
	if err := validateAutomationURL(destination.Endpoint, true); err != nil {
		return "", err
	}
	endpoint, err := url.Parse(strings.TrimRight(destination.Endpoint, "/"))
	if err != nil {
		return "", err
	}
	bucket := strings.Trim(destination.Bucket, "/")
	if bucket == "" || strings.Contains(bucket, "..") {
		return "", fmt.Errorf("invalid S3 bucket")
	}
	segments := []string{bucket}
	for _, segment := range strings.Split(strings.Trim(objectKey, "/"), "/") {
		if segment != "" {
			segments = append(segments, segment)
		}
	}
	encoded := make([]string, 0, len(segments))
	for _, segment := range segments {
		encoded = append(encoded, url.PathEscape(segment))
	}
	endpoint.Path = strings.TrimRight(endpoint.Path, "/") + "/" + strings.Join(encoded, "/")
	endpoint.RawPath = ""
	endpoint.RawQuery = ""
	endpoint.Fragment = ""
	return endpoint.String(), nil
}

func signS3Request(request *http.Request, destination BackupDestination, payloadHash string, now time.Time) {
	region := strings.TrimSpace(destination.Region)
	if region == "" {
		region = "us-east-1"
	}
	amzDate := now.Format("20060102T150405Z")
	date := now.Format("20060102")
	request.Header.Set("X-Amz-Date", amzDate)
	request.Host = request.URL.Host

	headerNames := make([]string, 0, len(request.Header)+1)
	headers := map[string]string{"host": strings.ToLower(request.URL.Host)}
	for name, values := range request.Header {
		lower := strings.ToLower(strings.TrimSpace(name))
		if lower == "authorization" || lower == "user-agent" || lower == "content-length" {
			continue
		}
		headers[lower] = strings.Join(values, ",")
	}
	for name := range headers {
		headerNames = append(headerNames, name)
	}
	sort.Strings(headerNames)
	var canonicalHeaders strings.Builder
	for _, name := range headerNames {
		canonicalHeaders.WriteString(name)
		canonicalHeaders.WriteByte(':')
		canonicalHeaders.WriteString(strings.Join(strings.Fields(headers[name]), " "))
		canonicalHeaders.WriteByte('\n')
	}
	signedHeaders := strings.Join(headerNames, ";")
	canonicalURI := request.URL.EscapedPath()
	if canonicalURI == "" {
		canonicalURI = "/"
	}
	canonicalQuery := canonicalQueryString(request.URL.Query())
	canonicalRequest := strings.Join([]string{
		request.Method, canonicalURI, canonicalQuery, canonicalHeaders.String(), signedHeaders, payloadHash,
	}, "\n")
	canonicalHash := sha256.Sum256([]byte(canonicalRequest))
	scope := date + "/" + region + "/s3/aws4_request"
	stringToSign := "AWS4-HMAC-SHA256\n" + amzDate + "\n" + scope + "\n" + hex.EncodeToString(canonicalHash[:])
	dateKey := hmacSHA256([]byte("AWS4"+destination.SecretKey), date)
	regionKey := hmacSHA256(dateKey, region)
	serviceKey := hmacSHA256(regionKey, "s3")
	signingKey := hmacSHA256(serviceKey, "aws4_request")
	signature := hex.EncodeToString(hmacSHA256(signingKey, stringToSign))
	request.Header.Set("Authorization", "AWS4-HMAC-SHA256 Credential="+destination.AccessKey+"/"+scope+", SignedHeaders="+signedHeaders+", Signature="+signature)
}

func canonicalQueryString(values url.Values) string {
	if len(values) == 0 {
		return ""
	}
	keys := make([]string, 0, len(values))
	for key := range values {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	parts := make([]string, 0)
	for _, key := range keys {
		items := append([]string(nil), values[key]...)
		sort.Strings(items)
		for _, value := range items {
			parts = append(parts, awsEncode(key)+"="+awsEncode(value))
		}
	}
	return strings.Join(parts, "&")
}

func awsEncode(value string) string {
	encoded := url.QueryEscape(value)
	encoded = strings.ReplaceAll(encoded, "+", "%20")
	encoded = strings.ReplaceAll(encoded, "%7E", "~")
	return encoded
}

func hmacSHA256(key []byte, value string) []byte {
	mac := hmac.New(sha256.New, key)
	_, _ = mac.Write([]byte(value))
	return mac.Sum(nil)
}

var _ = path.Clean
