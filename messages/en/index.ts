import admin from "./admin";
import app from "./app";
import apply from "./apply";
import auth from "./auth";
import errors from "./errors";
import guardian from "./guardian";
import labels from "./labels";
import legal from "./legal";
import mail from "./mail";
import notifications from "./notifications";
import site from "./site";
import ui from "./ui";

const messages = { admin, app, apply, auth, errors, guardian, labels, legal, mail, notifications, site, ui };
export default messages;
export type Messages = typeof messages;
