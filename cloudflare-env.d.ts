declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    VCS_ORIGIN?: string;
    APP_ORIGIN?: string;
    VCS_CLIENT_ID?: string;
    VCS_DEV_AUTH?: string;
  }
}
