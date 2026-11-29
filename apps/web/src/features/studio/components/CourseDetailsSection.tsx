import { Check } from 'lucide-react';
import type { Dispatch } from 'react';
import type { Tag } from '../../../types/models';
import type { CourseDraft, DraftAction } from './course-draft';

export function CourseDetailsSection({
  draft,
  dispatch,
  tags,
}: {
  draft: CourseDraft;
  dispatch: Dispatch<DraftAction>;
  tags: Tag[];
}) {
  return (
    <section className="editor-section">
      <h3>Course details</h3>
      <div className="editor-fields">
        <label>
          Title
          <input
            value={draft.title}
            required
            minLength={3}
            maxLength={160}
            onChange={(event) =>
              dispatch({
                type: 'field',
                field: 'title',
                value: event.target.value,
              })
            }
          />
        </label>
        <label>
          Summary
          <input
            value={draft.summary}
            required
            minLength={10}
            maxLength={500}
            onChange={(event) =>
              dispatch({
                type: 'field',
                field: 'summary',
                value: event.target.value,
              })
            }
          />
        </label>
        <label className="full-field">
          Description
          <textarea
            rows={5}
            required
            minLength={20}
            maxLength={10000}
            value={draft.description}
            onChange={(event) =>
              dispatch({
                type: 'field',
                field: 'description',
                value: event.target.value,
              })
            }
          />
        </label>
        <label>
          Level
          <select
            value={draft.difficulty}
            onChange={(event) =>
              dispatch({
                type: 'field',
                field: 'difficulty',
                value: event.target.value,
              })
            }
          >
            <option value="beginner">Beginner</option>
            <option value="intermediate">Intermediate</option>
            <option value="advanced">Advanced</option>
          </select>
        </label>
        <label>
          Price (VND)
          <input
            type="number"
            required
            step="1"
            min="0"
            max="250000000"
            value={draft.priceVnd}
            onChange={(event) =>
              dispatch({
                type: 'field',
                field: 'priceVnd',
                value: Number(event.target.value),
              })
            }
          />
        </label>
      </div>
      <fieldset>
        <legend>Topics</legend>
        <p className="field-hint">
          Choose the subjects that best describe this course.
        </p>
        <div className="studio-topic-grid">
          {tags.map((tag) => (
            <label
              key={tag._id}
              className={
                draft.tagIds.includes(tag._id)
                  ? 'studio-topic-option selected'
                  : 'studio-topic-option'
              }
            >
              <input
                type="checkbox"
                checked={draft.tagIds.includes(tag._id)}
                onChange={() =>
                  dispatch({
                    type: 'tags',
                    value: draft.tagIds.includes(tag._id)
                      ? draft.tagIds.filter((id) => id !== tag._id)
                      : [...draft.tagIds, tag._id],
                  })
                }
              />
              <span>{tag.name}</span>
              <span className="studio-topic-indicator" aria-hidden="true">
                <Check size={14} strokeWidth={2.5} />
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    </section>
  );
}
