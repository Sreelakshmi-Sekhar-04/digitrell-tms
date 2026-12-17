import { savePendingAction } from '../assistant.actions';
import type { ActionDefinition, Tool, ToolError } from '../assistant.types';

/**
 * The prepare_<kind> tool of an action: validates through the action's prepare(), stores the pending action
 * and puts its card on the turn. Writes nothing else; the user's Confirm does the work.
 */
export function actionTool(def: ActionDefinition): Tool {
  return {
    spec: { name: def.tool.name, description: def.tool.description, parameters: def.tool.parameters },
    label: def.tool.label,
    async run(ctx, args) {
      const out = await def.prepare(ctx, args);
      if ('prepared' in out) return out satisfies ToolError;
      const action = await savePendingAction(ctx, def, out);
      if (ctx.prepared) ctx.prepared.action = action;
      return {
        prepared: true,
        summary: out.lines.filter((l) => !def.cardOnly?.includes(l.label)),
        // The carriers on the card with this shipper's own review of each; the reply may mention a warning using only these notes.
        ...(out.select
          ? { carriers: out.select.options.map((o) => ({ name: o.name, detail: o.detail, ...(o.note ? { note: o.note, warning: !!o.warn } : {}) })) }
          : {}),
        next: 'Nothing is done yet. Tell the user to check the card and press the confirm button.',
      };
    },
  };
}
