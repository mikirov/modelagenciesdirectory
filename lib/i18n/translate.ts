import { createTranslator } from "next-intl";
import messages from "@/messages/en";

/** Translator for code that runs outside a page: emails, the daily job and the API. */
export const errorText = createTranslator({ locale: "en", messages, namespace: "errors" });
export const mailText = createTranslator({ locale: "en", messages, namespace: "mail" });
export const notificationText = createTranslator({ locale: "en", messages, namespace: "notifications" });
export const adminText = createTranslator({ locale: "en", messages, namespace: "admin" });
export const memberText = createTranslator({ locale: "en", messages, namespace: "member" });
export const labelText = createTranslator({ locale: "en", messages, namespace: "labels" });
