import { Star } from 'lucide-react';

export function CourseRating({
  averageRating,
  reviewCount = 0,
}: {
  averageRating?: number | null;
  reviewCount?: number;
}) {
  return (
    <p className="course-rating">
      <Star
        size={18}
        aria-hidden="true"
        fill={reviewCount ? 'currentColor' : 'none'}
      />
      {reviewCount && averageRating != null
        ? `${averageRating.toFixed(1)} / 5 · ${reviewCount} ${reviewCount === 1 ? 'rating' : 'ratings'}`
        : 'No student ratings yet.'}
    </p>
  );
}
