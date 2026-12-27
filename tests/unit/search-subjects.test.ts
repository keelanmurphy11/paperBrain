import { expect, it } from "vitest";
import { explainSubject } from "../../supabase/functions/search-meaning/subjects";

it("explains a listed subject and leaves other searches alone", () => {
  expect(explainSubject("Tantrums!")).toBe(
    "Tantrums!, raising young children, crying and parents"
  );
  // Whole words only: "flu" is listed, "influence" is not.
  expect(explainSubject("influence")).toBeNull();
  expect(explainSubject("Andy Galpin")).toBeNull();
});
