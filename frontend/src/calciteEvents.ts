/** Reads `value` from a Calcite input/select event target. */
export const eventValue = (event: Event): string => {
  const target = event.target;
  return target !== null && "value" in target && typeof target.value === "string" ? target.value : "";
};
