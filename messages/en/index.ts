import app from "./app";
import auth from "./auth";
import errors from "./errors";
import legal from "./legal";
import mail from "./mail";
import notifications from "./notifications";
import site from "./site";
import ui from "./ui";

const messages = { app, auth, errors, site, ui, legal, mail, notifications };
export default messages;
export type Messages = typeof messages;
