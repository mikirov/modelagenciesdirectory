import legal from "./legal";
import site from "./site";
import ui from "./ui";

const messages = { site, ui, legal };
export default messages;
export type Messages = typeof messages;
