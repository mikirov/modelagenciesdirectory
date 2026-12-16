import { expect, test } from "bun:test";
import { smtpDiagnostics } from "@/lib/mail";

test("the SMTP reply is logged with every address masked", () => {
  const line = smtpDiagnostics(
    { name: "Error", code: "EMESSAGE", responseCode: 550, command: "DATA", response: "550 5.4.6 Sender is not allowed to relay emails <no-reply@x.com> for someone@gmail.com" },
    "smtppro.zoho.eu", "465",
  );
  expect(line).toBe('Error code=EMESSAGE responseCode=550 command=DATA host=smtppro.zoho.eu:465 reply="550 5.4.6 Sender is not allowed to relay emails <<address>> for <address>"');
});
