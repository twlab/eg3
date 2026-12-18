// Verify the recipient for both initial registration and subsequent codes.
// Cognito still requires proof of mailbox ownership. Do not log the event.
export async function handler(event) {
  const email = event?.request?.userAttributes?.email;
  const { TEST_EMAIL, SECOND_TEST_EMAIL } = process.env;
  // Only compare whole addresses. Keep dots and +tags distinct for testing
  // two accounts whose messages may be delivered to the same mailbox.
  const matches = address => address && typeof email === "string" &&
    email.toLowerCase() === address.toLowerCase();
  if (!TEST_EMAIL || !(matches(TEST_EMAIL) || matches(SECOND_TEST_EMAIL))) {
    throw new Error("Sign-in is restricted to the configured test inboxes.");
  }
  return event;
}
