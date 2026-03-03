# Deadline Intelligence

Chrome Extension (Manifest V3) that detects important deadlines on web pages and helps track them with reminders.

## Features

- Detects deadline-like dates from page content.
- Classifies dates (upcoming, today, ongoing, past, tentative).
- Opens a side panel with:
- `This Page` view for detected deadlines.
- `My Tracker` view for saved deadlines.
- Supports reminder alarms and browser notifications.
- Shows extension badge counts for detected/saved alerts.

## Project Structure

- `manifest.json` - Extension manifest and permissions.
- `background.js` - Service worker (badge, side panel behavior, alarms, notifications).
- `content.js` - In-page scanning and extraction pipeline.
- `sidepanel.html` / `sidepanel.js` - Main UI for detection and tracking.
- `popup.html` / `popup.js` - Popup tracker UI.
- `styles.css` - Shared styling.
- `utils/`
- `dateParser.js` - Date extraction and range inference.
- `contextDetector.js` - Relevance/context classification.
- `classifier.js` - Status and countdown classification.
- `storageManager.js` - Storage/cache/reminder helpers.
- `test_page.html` - Local page to manually test detection behavior.

## Local Development

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select this repository folder.
5. Use the extension action icon to open the side panel.

After code changes, click **Reload** on the extension card.

## Reminder/Notification Testing

1. Open `chrome://extensions`.
2. Open your extension's **Service Worker** inspector.
3. Trigger a test notification:

```js
chrome.notifications.create('di_manual_test', {
  type: 'basic',
  iconUrl: 'icons/icon128.png',
  title: 'Deadline Intelligence',
  message: 'Test notification',
  priority: 2
}, () => console.log(chrome.runtime.lastError || 'shown'));
```

4. To test alarm path, create a reminder alarm for a few seconds later and inspect `di_in_app_alerts` in `chrome.storage.local`.

## Notes

- This extension currently requests broad host access (`<all_urls>`) to scan pages.
- Detection quality depends on page structure and available date/context text.

## License

MIT - see [LICENSE](LICENSE).
