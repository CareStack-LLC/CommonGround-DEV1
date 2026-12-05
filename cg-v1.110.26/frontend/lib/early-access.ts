/**
 * The one public offer while CommonGround is pre-launch: early access.
 * Every marketing page reads its wording from here, so the offer is said one
 * way everywhere. There is no early-access discount: the only discount is annual
 * billing on paid plans. (Signed-in users still see plan trials in the app.)
 */
export const EARLY_ACCESS: {
  cta: string;
  href: string;
  offer: string;
  terms: string[];
  termsLine: string;
} = {
  cta: 'Get early access',
  href: '/early-access',
  /** The promise in one sentence. */
  offer: 'Join early access free. No card needed, and you can start without the other parent.',
  /** The same terms as short chips. */
  terms: ['Free to join', 'No card'],
  /** The chips as one line. */
  termsLine: 'Free to join · No card',
};
