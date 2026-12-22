// These suites use in-memory fixtures. The pool validates configuration on
// import, so give it a loopback placeholder even on a clean checkout.
process.env.DATABASE_URL = "postgresql://tortes_test:tortes_test@127.0.0.1:1/tortes_test";
process.env.SESSION_SECRET = "test-only-session-secret";
process.env.GOOGLE_CLIENT_ID = "test-only-google-client";
process.env.GOOGLE_CLIENT_SECRET = "test-only-google-secret";
process.env.CLERK_PUBLISHABLE_KEY = `pk_live_${Buffer.from("clerk.example.invalid$").toString("base64")}`;
process.env.CLERK_SECRET_KEY = "sk_live_test_only";
process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "silent";
delete process.env.APP_ORIGIN;
