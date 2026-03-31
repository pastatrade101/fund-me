update platform_fee_settings
set fee_percentage = 2,
    minimum_fee = 50,
    maximum_fee = 3000,
    updated_at = now()
where is_active = true
  and fee_percentage = 1.5
  and minimum_fee = 200
  and maximum_fee = 3000;

notify pgrst, 'reload schema';
