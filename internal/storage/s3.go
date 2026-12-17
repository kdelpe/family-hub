package storage

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	awshttp "github.com/aws/aws-sdk-go-v2/aws/transport/http"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
)

const (
	putLifetime = 15 * time.Minute
	getLifetime = time.Hour
)

type Config struct {
	// Empty for AWS (Lightsail buckets are S3 buckets); the local server's address otherwise.
	Endpoint string
	// What the browser reaches; presigned URLs are signed for this host. Empty means Endpoint.
	PublicEndpoint  string
	Region          string
	Bucket          string
	AccessKeyID     string
	SecretAccessKey string
	PathStyle       bool
}

// S3 is Storage over the S3 API: a Lightsail bucket in production, Garage locally.
type S3 struct {
	client  *s3.Client
	presign *s3.PresignClient
	bucket  string
}

func NewS3(cfg Config) *S3 {
	public := cfg.PublicEndpoint
	if public == "" {
		public = cfg.Endpoint
	}
	return &S3{
		client:  s3.New(s3.Options{}, cfg.options(cfg.Endpoint)),
		presign: s3.NewPresignClient(s3.New(s3.Options{}, cfg.options(public))),
		bucket:  cfg.Bucket,
	}
}

func (cfg Config) options(endpoint string) func(*s3.Options) {
	return func(o *s3.Options) {
		o.Region = cfg.Region
		o.Credentials = credentials.NewStaticCredentialsProvider(cfg.AccessKeyID, cfg.SecretAccessKey, "")
		o.UsePathStyle = cfg.PathStyle
		// The browser can't compute the SDK's default body checksum for a presigned PUT, and older servers reject it.
		o.RequestChecksumCalculation = aws.RequestChecksumCalculationWhenRequired
		o.ResponseChecksumValidation = aws.ResponseChecksumValidationWhenRequired
		if endpoint != "" {
			o.BaseEndpoint = aws.String(endpoint)
		}
	}
}

func (s *S3) PresignPut(ctx context.Context, key, contentType string, size int64) (Upload, error) {
	// The signer leaves a zero length unsigned, and the link would then take any size.
	if size <= 0 {
		return Upload{}, fmt.Errorf("presign put: size %d: %w", size, ErrNoSize)
	}
	req, err := s.presign.PresignPutObject(ctx, &s3.PutObjectInput{
		Bucket: aws.String(s.bucket), Key: aws.String(key), ContentType: aws.String(contentType), ContentLength: aws.Int64(size),
	}, s3.WithPresignExpires(putLifetime))
	if err != nil {
		return Upload{}, fmt.Errorf("presign put: %w", err)
	}
	headers := map[string]string{}
	for name, values := range req.SignedHeader {
		// The browser sends these itself and refuses to let a script set them.
		if name == "Host" || name == "Content-Length" || len(values) == 0 {
			continue
		}
		headers[name] = values[0]
	}
	return Upload{URL: req.URL, Headers: headers}, nil
}

// PublicOrigin is the scheme and host the browser loads from and uploads to, for the page's CSP. It's read off a
// presigned link, so it follows the SDK's own choice of virtual-hosted or path-style addresses.
func (s *S3) PublicOrigin(ctx context.Context) (string, error) {
	link, err := s.PresignGet(ctx, "origin")
	if err != nil {
		return "", err
	}
	u, err := url.Parse(link)
	if err != nil {
		return "", fmt.Errorf("parse presigned url: %w", err)
	}
	return u.Scheme + "://" + u.Host, nil
}

func (s *S3) PresignGet(ctx context.Context, key string) (string, error) {
	req, err := s.presign.PresignGetObject(ctx, &s3.GetObjectInput{Bucket: aws.String(s.bucket), Key: aws.String(key)},
		s3.WithPresignExpires(getLifetime))
	if err != nil {
		return "", fmt.Errorf("presign get: %w", err)
	}
	return req.URL, nil
}

func (s *S3) Head(ctx context.Context, key string) (Object, error) {
	out, err := s.client.HeadObject(ctx, &s3.HeadObjectInput{Bucket: aws.String(s.bucket), Key: aws.String(key)})
	if err != nil {
		if notFound(err) {
			return Object{}, ErrNotFound
		}
		return Object{}, fmt.Errorf("head object: %w", err)
	}
	return Object{Size: aws.ToInt64(out.ContentLength), ContentType: aws.ToString(out.ContentType)}, nil
}

// Delete succeeds for a key that's already gone.
func (s *S3) Delete(ctx context.Context, key string) error {
	if _, err := s.client.DeleteObject(ctx, &s3.DeleteObjectInput{Bucket: aws.String(s.bucket), Key: aws.String(key)}); err != nil {
		return fmt.Errorf("delete object: %w", err)
	}
	return nil
}

// A HEAD answer has no body, so a missing key shows only as its status.
func notFound(err error) bool {
	var resp *awshttp.ResponseError
	return errors.As(err, &resp) && resp.HTTPStatusCode() == http.StatusNotFound
}
