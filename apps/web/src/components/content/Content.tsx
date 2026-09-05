import { ChevronDown, ChevronUp } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { Link } from 'react-router-dom';
import remarkGfm from 'remark-gfm';
import type { Author, Tag } from '../../types/models';

export function TagPills({ tags }: { tags?: Tag[] }) {
  return (
    <div className="tag-pills" aria-label="Topics">
      {tags?.map((tag) => (
        <span key={tag._id || tag.slug} className="tag">
          {tag.name}
        </span>
      ))}
    </div>
  );
}

export function Markdown({ children }: { children: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]}>
        {children}
      </ReactMarkdown>
    </div>
  );
}

export function AuthorProfileLink({
  author,
  prefix = 'by ',
}: {
  author?: Author;
  prefix?: string;
}) {
  const label = `${prefix}${author?.displayName || 'CodeNest member'}`;
  return author?._id ? (
    <Link className="author-profile-link" to={`/users/${author._id}`}>
      {label}
    </Link>
  ) : (
    <span>{label}</span>
  );
}

export function VoteBox({
  score,
  onVote,
  activeVote = 0,
  disabled = false,
}: {
  score: number;
  onVote: (value: 1 | -1) => void;
  activeVote?: number;
  disabled?: boolean;
}) {
  return (
    <div className="vote-box">
      <button
        type="button"
        className={activeVote === 1 ? 'active' : ''}
        aria-label="Upvote"
        aria-pressed={activeVote === 1}
        disabled={disabled}
        onClick={() => onVote(1)}
      >
        <ChevronUp aria-hidden="true" />
      </button>
      <strong aria-label={`${score} votes`}>{score}</strong>
      <button
        type="button"
        className={activeVote === -1 ? 'active' : ''}
        aria-label="Downvote"
        aria-pressed={activeVote === -1}
        disabled={disabled}
        onClick={() => onVote(-1)}
      >
        <ChevronDown aria-hidden="true" />
      </button>
    </div>
  );
}
