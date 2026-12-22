/** The position shown in the header, such as "Level 4, step 3". */
export function stepLabel(stepId: string): string {
  const [level, step] = stepId.split(".");
  return step === undefined ? `Level ${level}` : `Level ${level}, step ${step}`;
}
