import { BookOpen } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { request } from '../../../api';
import type { Course, Tag } from '../../../types/models';
import { errorText } from '../../../utils/format';

export function CreateCourseForm({
  tags,
  token,
  onCreated,
  onCancel,
  onError,
}: {
  tags: Tag[];
  token: string | null;
  onCreated: (course: Course) => Promise<void>;
  onCancel?: () => void;
  onError: (value: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    onError('');
    try {
      const course = await request<Course>('/courses', token, {
        method: 'POST',
        body: JSON.stringify({
          title: data.get('title'),
          summary: data.get('summary'),
          description: data.get('description'),
          tagIds: [data.get('tagId')],
          difficulty: data.get('difficulty'),
          priceVnd: Number(data.get('priceVnd')),
          modules: [
            {
              title: 'Getting started',
              lessons: [
                {
                  title: 'Welcome and learning goals',
                  description:
                    'Introduce the course outcomes and learning path.',
                  transcript: 'Add the accessible lesson transcript here.',
                  durationSeconds: 300,
                },
              ],
            },
          ],
        }),
      });
      await onCreated(course);
    } catch (caught) {
      onError(errorText(caught));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="form-card" onSubmit={submit} aria-busy={busy}>
      <div className="form-card-heading">
        <span>
          <BookOpen aria-hidden="true" />
        </span>
        <div>
          <h2>Create a course draft</h2>
          <p>
            Start with the course promise. You can edit every module and lesson
            next.
          </p>
        </div>
      </div>
      <label>
        Title
        <input
          name="title"
          required
          minLength={3}
          maxLength={160}
          disabled={busy}
        />
      </label>
      <label>
        Summary
        <input
          name="summary"
          required
          minLength={10}
          maxLength={500}
          disabled={busy}
        />
      </label>
      <label>
        Description
        <textarea
          name="description"
          required
          minLength={20}
          maxLength={10000}
          rows={5}
          disabled={busy}
        />
      </label>
      <label>
        Primary topic
        <select name="tagId" required disabled={busy}>
          {tags.map((tag) => (
            <option key={tag._id} value={tag._id}>
              {tag.name}
            </option>
          ))}
        </select>
      </label>
      <div className="form-row">
        <label>
          Level
          <select name="difficulty" disabled={busy}>
            <option value="beginner">Beginner</option>
            <option value="intermediate">Intermediate</option>
            <option value="advanced">Advanced</option>
          </select>
        </label>
        <label>
          Price (VND)
          <input
            name="priceVnd"
            type="number"
            min="0"
            max="250000000"
            defaultValue="0"
            required
            disabled={busy}
          />
        </label>
      </div>
      <div className="action-row">
        <button className="button" disabled={busy || !tags.length}>
          {busy ? 'Creating…' : 'Create draft'}
        </button>
        {onCancel && (
          <button
            className="button secondary"
            type="button"
            disabled={busy}
            onClick={onCancel}
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
