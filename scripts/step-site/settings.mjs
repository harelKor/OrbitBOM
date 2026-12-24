// What the step site shares (docs: README.md beside this). Everything here is this computer only.
export const STAND_IN_PORT = Number(process.env.STEP_STAND_IN_PORT || 9790);
export const SITE_PORT = Number(process.env.STEP_SITE_PORT || 3410);
export const STAND_IN = `http://127.0.0.1:${STAND_IN_PORT}`;

// Set over .env.local, only in the processes these scripts start: made-up keys the stand-in never checks.
export const ENV = {
  STEP_STAND_IN: STAND_IN,
  ONSHAPE_TOKEN_KEY: "step-site-only-not-a-real-key-0123456789",
  ONSHAPE_CLIENT_ID: "step-site",
  ONSHAPE_CLIENT_SECRET: "step-site",
  R2_ENDPOINT: `${STAND_IN}/r2`,
  R2_ACCESS_KEY_ID: "step-site",
  R2_SECRET_ACCESS_KEY: "step-site",
  R2_BUCKET: "step-site",
};
