type ClipboardNotify = {
  ok: (title: string, description?: string) => void;
  fail: (error: unknown, title?: string) => void;
};

export async function copyMapLink(
  url: string,
  writeText: (value: string) => Promise<void>,
  notify: ClipboardNotify,
) {
  let copied = false;
  try {
    await writeText(url);
    copied = true;
  } catch {
    copied = false;
  }

  if (copied) {
    notify.ok('Map link copied', 'The current map view is ready to share.');
  } else {
    notify.fail('Your browser did not allow clipboard access. Check browser permissions and try again.', 'Could not copy map link');
  }
}
