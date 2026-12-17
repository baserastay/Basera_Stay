import type { TextGroup } from './registry'

export const reviewsTexts: TextGroup = {
  id: 'reviews',
  title: 'Guest reviews & videos sections',
  items: [
    {"key": "reviews.subtitle", "label": "Reviews: text under the title", "default": "Hear authentic stories and experiences shared by our happy guests. Their words reflect the memorable moments we strive to create every day.", "long": true},
    {"key": "reviews.via", "label": "Reviews: \"via\" line under the guest name", "default": "via {source}", "hint": "{source} is the review site, e.g. Google"},
    {"key": "reviews.sectionLabel", "label": "Reviews: section description (for screen readers)", "default": "Customer reviews and testimonials for Aravali Farm"},
    {"key": "reviews.carouselLabel", "label": "Reviews: slider description (for screen readers)", "default": "Customer reviews carousel"},
    {"key": "reviews.prevReview", "label": "Reviews: previous button description", "default": "Previous review"},
    {"key": "reviews.nextReview", "label": "Reviews: next button description", "default": "Next review"},
    {"key": "reviews.paginationLabel", "label": "Reviews: dots description", "default": "Review pagination"},
    {"key": "reviews.goToReview", "label": "Reviews: dot button description", "default": "Go to review {number} of {total}", "hint": "{number} is the position, {total} the count"},
    {"key": "reviews.sourceLogoAlt", "label": "Reviews: review-site logo description", "default": "{source} review for Aravali Farm - Private Farmhouse in Gurgaon", "hint": "{source} is the review site"},
    {"key": "reviews.starsLabel", "label": "Reviews: star rating description", "default": "{rating} out of 5 stars", "hint": "{rating} is the number of stars"},
    {"key": "reviews.reviewFromLabel", "label": "Reviews: source description", "default": "Review from {source}", "hint": "{source} is the review site"},
    {"key": "reviews.photoLabel", "label": "Reviews: guest photo description", "default": "Guest photo {number} of {total}", "hint": "{number} is the position, {total} the count"},
    {"key": "reviews.goToPhoto", "label": "Reviews: photo dot description", "default": "Go to photo {number}", "hint": "{number} is the photo position"},
    {"key": "reviews.reelsSectionLabel", "label": "Videos: section description (for screen readers)", "default": "Guest reels and social proof"},
    {"key": "reviews.reelLabel", "label": "Videos: video description when it has no title", "default": "Guest reel {number}", "hint": "{number} is the video position"},
    {"key": "reviews.reelPagination", "label": "Videos: dots description", "default": "Reel pagination"},
    {"key": "reviews.prevReel", "label": "Videos: previous button description", "default": "Previous reel"},
    {"key": "reviews.nextReel", "label": "Videos: next button description", "default": "Next reel"},
    {"key": "reviews.goToReel", "label": "Videos: dot button description", "default": "Go to reel {number} of {total}", "hint": "{number} is the position, {total} the count"},
  ],
}
