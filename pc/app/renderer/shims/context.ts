// The loaded model, shaped like the phone's llama.rn context, so the phone's dial and
// experiment code drives the PC engine unchanged.
import {afferent} from '../api';

let seq = 0;

async function tracked<T>(
  op: string,
  params: object,
  onProgress?: (done: number, total: number) => void,
  onToken?: (text: string) => void,
): Promise<T> {
  const tag = `r${++seq}`;
  let id: number | null = null;
  const offs = [
    afferent.engine.onStarted(s => {
      if (s.tag === tag) {
        id = s.id;
      }
    }),
    afferent.engine.onProgress(p => {
      if (p.id === id) {
        onProgress?.(p.done, p.total);
      }
    }),
    afferent.engine.onToken(t => {
      if (t.id === id) {
        onToken?.(t.text);
      }
    }),
  ];
  try {
    return await afferent.engine.call<T>(op, params, tag);
  } finally {
    offs.forEach(f => f());
  }
}

export const desktopContext = {
  id: 1,
  steering<T = any>(op: string, params: object = {}, onProgress?: (done: number, total: number) => void) {
    return tracked<T>(op, params, onProgress);
  },
  completion(params: Record<string, unknown>, onToken?: (data: {token: string}) => void) {
    return tracked<{text: string; tokens_predicted: number}>(
      'completion',
      {...params, emit_partial_completion: !!onToken},
      undefined,
      onToken ? text => onToken({token: text}) : undefined,
    );
  },
  clearCache: (_full?: boolean) => afferent.engine.call('clear'),
  applyLoraAdapters: (list: Array<{path: string; scaled?: number}>) => afferent.engine.call('lora', {list}),
  removeLoraAdapters: () => afferent.engine.call('lora', {list: []}),
  async getFormattedChat(messages: unknown[], _template?: string, opts?: {enable_thinking?: boolean}) {
    const r = await afferent.engine.call<{prompt: string}>('format', {messages, enable_thinking: opts?.enable_thinking ?? false});
    return {type: 'jinja', prompt: r.prompt};
  },
  stopCompletion: () => afferent.engine.stop(),
  cancelSteering: () => afferent.engine.stop(),
};
export type DesktopContext = typeof desktopContext;
