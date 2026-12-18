import { CognitoIdentityProvider } from "@aws-sdk/client-cognito-identity-provider";
import { handleAuth } from "./auth/service.mjs";

// A successful exchange rotates the token. Let the browser serialize retries.
const cognito = new CognitoIdentityProvider({ maxAttempts: 1 });
export const handler = (event) => handleAuth(event, cognito);
