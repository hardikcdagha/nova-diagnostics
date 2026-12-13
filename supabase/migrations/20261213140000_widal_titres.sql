-- Widal test (slide agglutination): each of the four lines is picked from
-- Nil, 1:60, 1:120, 1:240 (the lab's dilutions), instead of
-- Nil, 1:20 ... 1:640. Lines: S. Typhi 'O' (WID_TO), S. Typhi 'H' (WID_TH),
-- S. Paratyphi 'AH' (WID_AH), S. Paratyphi 'BH' (WID_BH).
-- Results already entered keep their value (the order page still shows it).
-- Normal ranges are not touched; change them in Test catalogue if needed.
-- Safe to run twice.

update public.lab_parameters
   set result_type = 'option',
       options = array['Nil', '1:60', '1:120', '1:240']
 where code in ('WID_TO', 'WID_TH', 'WID_AH', 'WID_BH')
   and result_type in ('text', 'option');
