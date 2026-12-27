import type { CreatedDto, FileDto, ProblemDto, RedirectDto } from "@/lib/api/dto";

export interface Option {
  value: string;
  label: string;
  help?: string;
}

export type FieldType =
  | "text" | "email" | "url" | "tel" | "number" | "date" | "money" | "password" | "code"
  | "textarea" | "select" | "multiselect" | "checkbox" | "radio" | "files" | "scores";

export interface FieldSpec {
  name: string;
  type?: FieldType;
  label: string;
  help?: string;
  required?: boolean;
  options?: Option[];
  defaultValue?: unknown;
  maxLength?: number;
  rows?: number;
  autoComplete?: string;
  /** Half width on larger screens. */
  half?: boolean;
  /** Starts a titled group above this field. */
  section?: { title: string; intro?: string };
  /** Only shown (and sent) while another field has one of these values. */
  showWhen?: { field: string; in: string[] } | { field: string; under: number };
  /** For a date of birth: said as soon as the date makes the person younger than this. */
  tooYoung?: { under: number; message: string };
  /** For files: what the upload is for. Decides who may open it. */
  purpose?: string;
  maxFiles?: number;
  accept?: string;
  min?: string;
  max?: string;
  suffix?: string;
  /** For checkboxes: these checkboxes are cleared when this one is unchecked. */
  clears?: string[];
  /** For checkboxes: these checkboxes are ticked when this one is checked. */
  ticks?: string[];
  /** Sends an empty answer when sendEmpty is on, even for selects and dates. */
  clearable?: boolean;
}

export type ApiError = ProblemDto["error"];

/** Forms post to many operations. What they may use from the answer is an id to go to, or an address to open. */
export type FormAnswer = Partial<CreatedDto & RedirectDto>;

export type UploadedFile = FileDto;
