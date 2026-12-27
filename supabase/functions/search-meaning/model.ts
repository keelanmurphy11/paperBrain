import { AVERAGE_PASSAGE, AVERAGE_QUERY } from "./average.ts";
import { explainSubject } from "./subjects.ts";

// Built into Supabase's function runtime. Notes never leave the project.
declare const Supabase: {
  ai: {
    Session: new (model: string) => {
      run(
        text: string,
        options: { mean_pool: boolean; normalize: boolean }
      ): Promise<number[]>;
    };
  };
};
const session = new Supabase.ai.Session("gte-small");

function decode({ scale, data }: { scale: number; data: string }): number[] {
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  return Array.from(new Int16Array(bytes.buffer), (value) => value * scale);
}
const averages = {
  query: decode(AVERAGE_QUERY),
  passage: decode(AVERAGE_PASSAGE),
};

const scaleToOne = (values: number[]) => {
  const length = Math.hypot(...values);
  return values.map((value) => value / length);
};

async function readText(kind: keyof typeof averages, text: string) {
  const raw = await session.run(text, { mean_pool: true, normalize: true });
  return scaleToOne(raw.map((value, i) => value - averages[kind][i]));
}

/** The meaning of a text as 384 numbers. Related texts get similar numbers. */
export async function readMeaning(
  kind: keyof typeof averages,
  text: string
): Promise<number[]> {
  let meaning = await readText(kind, text);
  const explained = kind === "query" ? explainSubject(text) : null;
  if (explained) {
    const subject = await readText(kind, explained);
    meaning = scaleToOne(meaning.map((value, i) => 0.4 * value + 0.6 * subject[i]));
  }
  return meaning.map((value) => Number(value.toFixed(5)));
}
