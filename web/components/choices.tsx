import { Button } from "@moritzbrantner/ui/components/stable/button";

type Choice = { id: string; label: string };

export function Choices(props: {
  label: string;
  choices: Choice[];
  chosen: string;
  onChoose(id: string): void;
}) {
  return (
    <div role="group" aria-label={props.label} className="flex flex-wrap gap-2">
      {props.choices.map(({ id, label }) => (
        <Button
          key={id}
          variant={id === props.chosen ? "default" : "outline"}
          aria-pressed={id === props.chosen}
          onClick={() => props.onChoose(id)}
        >
          {label}
        </Button>
      ))}
    </div>
  );
}
