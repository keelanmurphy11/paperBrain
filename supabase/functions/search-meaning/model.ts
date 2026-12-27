import { AVERAGE_PASSAGE, AVERAGE_QUERY } from "./average.ts";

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

/** The meaning of a text as 384 numbers. Related texts get similar numbers. */
export async function readMeaning(
  kind: keyof typeof averages,
  text: string
): Promise<number[]> {
  const raw = await session.run(text, { mean_pool: true, normalize: true });
  const centered = raw.map((value, i) => value - averages[kind][i]);
  const length = Math.hypot(...centered);
  return centered.map((value) => Number((value / length).toFixed(5)));
}
