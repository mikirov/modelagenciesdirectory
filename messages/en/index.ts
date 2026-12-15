import admin from "./admin";
import app from "./app";
import apply from "./apply";
import auth from "./auth";
import directory from "./directory";
import errors from "./errors";
import guardian from "./guardian";
import labels from "./labels";
import legal from "./legal";
import mail from "./mail";
import notifications from "./notifications";
import profile from "./profile";
import site from "./site";
import trust from "./trust";
import ui from "./ui";

const messages = { admin, app, apply, auth, directory, errors, guardian, labels, legal, mail, notifications, profile, site, trust, ui };
export default messages;
export type Messages = typeof messages;
