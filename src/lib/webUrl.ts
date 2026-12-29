import { z } from "zod";

// A link typed or sent by anyone that the site then shows as something to press: http(s) only.
export const webUrl = (error?: string) => z.url({ protocol: /^https?$/, error });
