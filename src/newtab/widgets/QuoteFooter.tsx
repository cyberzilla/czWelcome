import type { Locale } from '../../core/types';
import { getDailyQuote } from './quotes';

export function QuoteFooter({ locale }: { locale: Locale }) {
  const quote = getDailyQuote(new Date(), locale);
  return (
    <blockquote className="cz-quote-footer">
      “{quote.text}”
    </blockquote>
  );
}
