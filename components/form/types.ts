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
  /** For files: what the upload is for. Decides who may open it. */
  purpose?: string;
  maxFiles?: number;
  accept?: string;
  min?: string;
  max?: string;
  suffix?: string;
}

export interface ApiError {
  code: string;
  message: string;
  fields?: Record<string, string>;
}

export interface UploadedFile {
  id: string;
  name: string;
  size: number;
}
