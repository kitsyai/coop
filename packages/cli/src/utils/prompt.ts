import readline from "node:readline";
import readlinePromises from "node:readline/promises";
import process from "node:process";

export type PromptChoice = {
  label: string;
  value: string;
  hint?: string;
};

export async function ask(question: string, defaultValue = ""): Promise<string> {
  const rl = readlinePromises.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  const suffix = defaultValue ? ` (${defaultValue})` : "";
  const answer = (await rl.question(`${question}${suffix}: `)).trim();
  rl.close();
  return answer || defaultValue;
}

function renderSelect(question: string, choices: PromptChoice[], selected: number): void {
  process.stdout.write(`${question}\n`);
  for (let index = 0; index < choices.length; index += 1) {
    const choice = choices[index]!;
    const prefix = index === selected ? ">" : " ";
    const hint = choice.hint ? ` - ${choice.hint}` : "";
    process.stdout.write(` ${prefix} ${choice.label}${hint}\n`);
  }
  process.stdout.write("\nUse Up/Down arrows to choose, Enter to confirm.\n");
}

function moveCursorUp(lines: number): void {
  if (lines <= 0) return;
  readline.moveCursor(process.stdout, 0, -lines);
  readline.clearScreenDown(process.stdout);
}

export async function select(question: string, choices: PromptChoice[], defaultIndex = 0): Promise<string> {
  if (choices.length === 0) {
    throw new Error(`No choices available for '${question}'.`);
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    return choices[Math.min(Math.max(defaultIndex, 0), choices.length - 1)]!.value;
  }

  readline.emitKeypressEvents(process.stdin);
  const previousRawMode = process.stdin.isRaw;
  const wasPaused = typeof process.stdin.isPaused === "function" ? process.stdin.isPaused() : false;
  process.stdin.setRawMode(true);
  process.stdin.resume();

  let selected = Math.min(Math.max(defaultIndex, 0), choices.length - 1);
  const renderedLines = choices.length + 2;
  renderSelect(question, choices, selected);

  return await new Promise<string>((resolve, reject) => {
    const cleanup = () => {
      process.stdin.off("keypress", onKeypress);
      process.stdin.setRawMode(previousRawMode ?? false);
      if (wasPaused) {
        process.stdin.pause();
      }
      process.stdout.write("\n");
    };

    const rerender = () => {
      moveCursorUp(renderedLines + 1);
      renderSelect(question, choices, selected);
    };

    const onKeypress = (_input: string, key: readline.Key) => {
      if (key.name === "up") {
        selected = selected === 0 ? choices.length - 1 : selected - 1;
        rerender();
        return;
      }
      if (key.name === "down") {
        selected = selected === choices.length - 1 ? 0 : selected + 1;
        rerender();
        return;
      }
      if (key.name === "return") {
        const value = choices[selected]!.value;
        cleanup();
        resolve(value);
        return;
      }
      if (key.ctrl && key.name === "c") {
        cleanup();
        reject(new Error("Prompt cancelled."));
      }
    };

    process.stdin.on("keypress", onKeypress);
  });
}
