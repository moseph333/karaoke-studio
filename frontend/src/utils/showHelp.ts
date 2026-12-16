/**
 * The words of Help on a show's host screen (`show/ShowHelp`): a night's steps and the
 * fixes for what goes wrong most. They name controls by the words those show: change them
 * when a control's name changes.
 */

export interface ShowHelpRow {
  title: string;
  text: string;
}

/** A night, in the order it happens. */
export const SHOW_STEPS: readonly ShowHelpRow[] = [
  {
    title: 'Open the stage window',
    text: 'Connect the TV or the projector to this computer as a second screen (extended, not mirrored). Open the stage window, move it there, make it fill the screen and click in it once, so the browser lets it play sound. The room sees the lyrics or the karaoke video there; this screen stays yours.',
  },
  {
    title: 'Fill the queue',
    text: 'Add a singer with their song, or turn on Sign up by phone and let guests sign up by scanning the code.',
  },
  {
    title: 'Start the song',
    text: 'The top of the screen calls whoever is up next. Start the song when they are at the microphone; with Count singers in on, the TV counts them in first.',
  },
  {
    title: 'End it',
    text: 'Press Song is over when they are done, or Skip when they are not there. The next singer is called, and the house music plays in between.',
  },
  {
    title: 'Close the night',
    text: 'Call last call from Sign up by phone, and roll the credits on the TV after the last song.',
  },
];

/** What goes wrong most during a night, and what to do about it. */
export const SHOW_PROBLEMS: readonly ShowHelpRow[] = [
  {
    title: 'The stage window does not open',
    text: 'The browser stopped the new window. Allow pop-ups for this site in the address bar, then press Open stage window again.',
  },
  {
    title: 'A video does not play on the TV',
    text: 'Some videos YouTube will only play on its own site. The studio fetches a copy of those, which can take a minute; meanwhile you can pick another upload of the song.',
  },
  {
    title: 'There is no sound in the room',
    text: 'A library song plays from this window and a video from the stage window. Check that this computer’s sound goes to the room’s speakers, and the volume under Now singing. A video that stays silent is waiting for one click in the stage window.',
  },
  {
    title: 'Guests cannot sign up',
    text: 'Sign up by phone must be on and last call not yet passed. The phones must reach this server’s address: try the code on your own phone first.',
  },
  {
    title: 'The TV is not this computer’s second screen',
    text: 'The stage window only works on a screen of this computer: a TV on a cable, set to extend the desktop. A smart TV’s own browser, or another computer, cannot show it. With one screen only, keep this window in view and run the show from it.',
  },
  {
    title: 'This is somebody else’s show',
    text: 'This is the server’s main show, which everybody shares until they run one of their own. For a night of your own, add &room= and a name to this page’s address (it then ends in /?show=1&room=dana). That show has a queue, a code and a history of its own, and Run a show opens it from then on.',
  },
  {
    title: 'The applause meter hears nothing',
    text: 'Allow the microphone when the browser asks. Browsers give a page the microphone only over https or on this computer itself.',
  },
  {
    title: 'Something was ended by mistake',
    text: 'Put it back from under Now singing until the next song starts.',
  },
];
