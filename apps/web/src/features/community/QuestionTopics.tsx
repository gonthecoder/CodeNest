import { Check } from 'lucide-react';
import type { Tag } from '../../types/models';

export function QuestionTopics({
  tags,
  selected,
  onChange,
  disabled = false,
}: {
  tags: Tag[];
  selected: string[];
  onChange: (selected: string[]) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled}>
      <legend>Topics</legend>
      <p className="field-hint">
        Choose the topics that best describe the problem.
      </p>
      <div className="tag-choice-grid">
        {tags.map((tag) => (
          <label
            key={tag._id}
            className={
              selected.includes(tag._id) ? 'tag-choice selected' : 'tag-choice'
            }
            title={tag.description}
          >
            <input
              type="checkbox"
              checked={selected.includes(tag._id)}
              onChange={() =>
                onChange(
                  selected.includes(tag._id)
                    ? selected.filter((id) => id !== tag._id)
                    : [...selected, tag._id],
                )
              }
            />
            <span className="tag-choice-copy">
              <strong>{tag.name}</strong>
              <small>{tag.description}</small>
            </span>
            <span className="tag-choice-indicator" aria-hidden="true">
              <Check size={15} strokeWidth={2.5} />
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
