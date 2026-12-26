-- An otp/ message's row keeps its words with the code masked. The rows from before that rule get the same. A second run
-- finds none.
UPDATE public.messages
   SET subject = left(regexp_replace(subject, '(?<![0-9])[0-9]{4,8}(?![0-9])', repeat(chr(8226), 6), 'g'), 200),
       body = regexp_replace(body, '(?<![0-9])[0-9]{4,8}(?![0-9])', repeat(chr(8226), 6), 'g')
 WHERE (template_slug LIKE 'otp/%' OR metadata->>'kind' = 'otp')
   AND (subject ~ '(?<![0-9])[0-9]{4,8}(?![0-9])' OR body ~ '(?<![0-9])[0-9]{4,8}(?![0-9])');
