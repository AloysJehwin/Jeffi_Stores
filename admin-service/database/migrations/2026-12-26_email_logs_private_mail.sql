-- email_logs keeps a private mail without its body and with the code in its subject masked. The rows from before that
-- rule get the same. A second run finds none.
UPDATE public.email_logs
   SET subject = left(regexp_replace(subject, '(?<![0-9])[0-9]{4,8}(?![0-9])', repeat(chr(8226), 6), 'g'), 255),
       body_html = NULL,
       body_text = NULL
 WHERE kind = 'otp'
   AND (subject ~ '(?<![0-9])[0-9]{4,8}(?![0-9])' OR body_html IS NOT NULL OR body_text IS NOT NULL);
