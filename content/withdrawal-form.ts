import { entity, entityAddress } from "@/lib/entity";

/** The wording is fixed by law: Annex I(B) of Directive 2011/83/EU, and Приложение № 6 to ЗЗП. Only the trader and the service are filled in. */
export const withdrawalForm = (contact: string): string[] => [
  `To ${entity.legalName}, ${entityAddress}, ${contact}:`,
  "I/We (*) hereby give notice that I/We (*) withdraw from my/our (*) contract for the provision of the following service: MAD. membership",
  "Ordered on (*)/received on (*):",
  "Name of consumer(s):",
  "Address of consumer(s):",
  "Signature of consumer(s) (only if this form is notified on paper):",
  "Date:",
  "(*) Delete as appropriate.",
];

export const withdrawalFormBg = (contact: string, address: string): string[] => [
  `До „${entity.registeredName}“ ЕООД, ${address}, ${contact}:`,
  "С настоящото уведомявам/уведомяваме*, че се отказвам/отказваме* от сключения от мен/нас* договор за предоставяне на следната услуга: членство в MAD.",
  "Поръчано на*/получено на*:",
  "Име на потребителя/ите:",
  "Адрес на потребителя/ите:",
  "Подпис на потребителя/ите (само в случай, че настоящият формуляр е на хартия):",
  "Дата:",
  "* Ненужното се зачертава.",
];
