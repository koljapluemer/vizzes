// The form a host renders from a viz's declared parameters. See doc/params.md.
import type { VizNode } from './graph.ts';
import type { ChoiceParam, NumberParam, Param, ToggleParam, Values } from './params.ts';

type Props = { viz: VizNode; values: Values; onChange: (patch: Record<string, unknown>) => void; className?: string };

export function ParamForm({ viz, values, onChange, className = '' }: Props) {
  const entries = Object.entries(viz.params);
  if (!entries.length && !viz.presets.length) return null;
  const groups = new Map<string, [string, Param][]>();
  for (const entry of entries) {
    const group = entry[1].group ?? '';
    groups.set(group, [...groups.get(group) ?? [], entry]);
  }
  return (
    <form className={`@container grid content-start gap-1.5 text-xs ${className}`} onSubmit={event => event.preventDefault()}>
      {viz.presets.length > 0 && (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Examples">
          {viz.presets.map(preset => {
            const active = Object.entries(preset.values).every(([key, value]) => values[key] === value);
            return (
              <button
                key={preset.label}
                type="button"
                aria-pressed={active}
                onClick={() => onChange(preset.values)}
                className="rounded-full border border-line px-2 py-0.5 aria-pressed:border-accent aria-pressed:bg-tint aria-pressed:text-accent"
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      )}
      {[...groups].map(([group, params]) => {
        const fields = params.map(([key, param]) => (
          <Field key={key} name={`${viz.id}-${key}`} param={param} value={values[key]} set={value => onChange({ [key]: value })} />
        ));
        return group
          ? <fieldset key={group} className="grid gap-1 border-t border-line pt-1"><legend className="font-semibold text-muted">{group}</legend>{fields}</fieldset>
          : <div key="" className="grid gap-1.5">{fields}</div>;
      })}
    </form>
  );
}

type FieldProps<P extends Param> = { name: string; param: P; value: unknown; set: (value: unknown) => void };

function Field(props: FieldProps<Param>) {
  switch (props.param.type) {
    case 'number': return <NumberField {...props as FieldProps<NumberParam>} />;
    case 'choice': return <ChoiceField {...props as FieldProps<ChoiceParam>} />;
    case 'toggle': return <ToggleField {...props as FieldProps<ToggleParam>} />;
  }
}

// Fields sit on one line in a wide form (a graph node) and put the control under
// the label in a narrow one (docked beside a frame).

function NumberField({ name, param, value, set }: FieldProps<NumberParam>) {
  return (
    <label className="grid grid-cols-[1fr_auto] items-center gap-x-2 @xs:grid-cols-[minmax(5rem,auto)_1fr_3.5rem]">
      <span>{param.label}</span>
      <input
        type="range" name={name} min={param.min} max={param.max} step={param.step} value={Number(value)}
        className="order-last col-span-2 w-full min-w-0 @xs:order-none @xs:col-span-1"
        onChange={event => set(event.target.valueAsNumber)}
      />
      <output className="text-right tabular-nums">{String(value)}{param.unit ? ` ${param.unit}` : ''}</output>
    </label>
  );
}

function ChoiceField({ name, param, value, set }: FieldProps<ChoiceParam>) {
  if (param.options.length > 4) {
    return (
      <label className="grid items-center gap-x-2 gap-y-0.5 @xs:grid-cols-[minmax(5rem,auto)_1fr]">
        <span>{param.label}</span>
        <select name={name} value={String(value)} onChange={event => set(event.target.value)} className="rounded border border-line bg-white px-1">
          {param.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
    );
  }
  return (
    <div className="grid items-center gap-x-2 gap-y-0.5 @xs:grid-cols-[minmax(5rem,auto)_1fr]" role="radiogroup" aria-label={param.label}>
      <span>{param.label}</span>
      <div className="flex overflow-hidden rounded border border-line">
        {param.options.map(option => (
          <button
            key={option.value} type="button" role="radio" aria-checked={value === option.value}
            onClick={() => set(option.value)}
            className="flex-1 px-1.5 py-0.5 not-last:border-r not-last:border-line aria-checked:bg-accent aria-checked:text-white"
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function ToggleField({ name, param, value, set }: FieldProps<ToggleParam>) {
  return (
    <label className="flex items-center gap-2">
      <input type="checkbox" name={name} checked={value === true} onChange={event => set(event.target.checked)} className="accent-accent" />
      <span>{param.label}</span>
    </label>
  );
}
