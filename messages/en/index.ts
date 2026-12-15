import errors from "./errors";
import legal from "./legal";
import site from "./site";
import ui from "./ui";

const messages = { errors, site, ui, legal };
export default messages;
export type Messages = typeof messages;
