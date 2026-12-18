// Verify the recipient for both initial registration and subsequent codes.
// Cognito still requires proof of mailbox ownership. Do not log the event.
export async function handler(event) {
  const email = event?.request?.userAttributes?.email;
  if (!process.env.TEST_EMAIL || typeof email !== "string" ||
      email.toLowerCase() !== process.env.TEST_EMAIL.toLowerCase()) {
    throw new Error("Sign-in is restricted to the mirror test inbox.");
  }
  return event;
}
