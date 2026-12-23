// The Worker's own check on an owner's address, with the same library checkemail.dev runs. Calling the site from here
// would put everyone behind one address and its limit of 100 a minute.
import checkemail from '@isan3/checkemail/dist/edge';
import consumer from '@isan3/checkemail/data/consumer_domains.txt';
import disposable from '@isan3/checkemail/data/disposable.txt';
import role from '@isan3/checkemail/data/role_based.txt';
import { mailboxChecker } from './mailcheck.js';

// Read once per isolate, which also shares the DNS cache between requests.
export const checkMailbox = mailboxChecker(checkemail, { consumer, disposable, role });
