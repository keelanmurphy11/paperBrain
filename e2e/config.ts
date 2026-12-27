/** Shared by the Playwright config, the local backend and the tests. */
export const APP_PORT = 3100;
export const BACKEND_PORT = 54390;
export const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`;
export const TEST_USER = { email: "tester@example.com", password: "test-password" };
