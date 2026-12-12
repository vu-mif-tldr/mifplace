-- Sign-in moved to Clerk, which keeps the sessions: the table of the password sign-in (007)
-- goes with its index. Administrators count and end sessions through the Clerk API.
DROP TABLE sessions;
