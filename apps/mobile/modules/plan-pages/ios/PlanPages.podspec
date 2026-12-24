Pod::Spec.new do |s|
  s.name           = 'PlanPages'
  s.version        = '1.0.0'
  s.summary        = 'Draws the pages of a plan PDF as pictures.'
  s.description    = 'Draws the pages of a plan PDF as pictures, on the phone, with the iPhone\'s own PDF reader.'
  s.license        = { type: 'UNLICENSED' }
  s.author         = 'Ross Built'
  s.homepage       = 'https://punch-list.expo.app'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.{h,m,swift}'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
