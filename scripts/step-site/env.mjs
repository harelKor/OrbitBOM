// load.ts's settings, in place before the app's modules read them.
import { ENV } from "./settings.mjs";
Object.assign(process.env, ENV);
