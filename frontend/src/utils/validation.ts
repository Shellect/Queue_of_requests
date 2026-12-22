export const TITLE_MAX_LENGTH = 200;
export const DESCRIPTION_MAX_LENGTH = 5000;

export interface RequestFormValues {
  title: string;
  description: string;
}

export interface RequestFormFieldErrors {
  title?: string;
  description?: string;
}

/**
 * Считает символы так же, как Python: эмодзи и другие суррогатные пары — один символ.
 */
export function getTextLength(value: string): number {
  return Array.from(value).length;
}

export function validateRequestForm(values: RequestFormValues): RequestFormFieldErrors {
  const errors: RequestFormFieldErrors = {};
  const titleLength = getTextLength(values.title);
  const descriptionLength = getTextLength(values.description);

  if (!values.title.trim()) {
    errors.title = 'Введите заголовок обращения.';
  } else if (titleLength > TITLE_MAX_LENGTH) {
    errors.title = `Заголовок не должен превышать ${TITLE_MAX_LENGTH} символов.`;
  }

  if (descriptionLength > DESCRIPTION_MAX_LENGTH) {
    errors.description = `Описание не должно превышать ${DESCRIPTION_MAX_LENGTH} символов.`;
  }

  return errors;
}

export function hasFieldErrors(errors: RequestFormFieldErrors): boolean {
  return Boolean(errors.title || errors.description);
}
