import { redirect } from 'next/navigation';

/**
 * Old address of the child's contact list. It called a parent-only API and
 * sent children to the parent login; the child's people live on My Circle.
 */
export default function ChildCircleContactsRedirect() {
  redirect('/my-circle/child/my-circle-page');
}
