import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Checks the code for common mistakes. Run with: npm run lint   (auto-fix the safe ones: npm run lint -- --fix)
export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    ".data/**",
    // Third-party animation components copied in from React Bits.
    "src/components/reactbits/**",
    // The sign-in code field, copied in from github.com/iayushch/otp-domino.
    "src/components/otp-domino/**",
  ]),
]);
