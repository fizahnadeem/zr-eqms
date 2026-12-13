<?php
// TEST ONLY. Seeds the local Moodle stand-in for the connector check. Run inside the container:
//   php /seed/seed.php      (from seed.sh). Writes the web service token to /seed/out/token; prints no secret.
define('CLI_SCRIPT', true);
require('/bitnami/moodle/config.php');
require_once($CFG->libdir . '/externallib.php');
require_once($CFG->libdir . '/gradelib.php');
require_once($CFG->dirroot . '/course/lib.php');
require_once($CFG->dirroot . '/user/lib.php');
require_once($CFG->dirroot . '/webservice/lib.php');

global $DB;
$admin = get_admin();
\core\session\manager::set_user($admin);

// Web services over REST, a service with exactly the four functions the EQMS reads.
set_config('enablewebservices', 1);
set_config('webserviceprotocols', 'rest');
$service = $DB->get_record('external_services', ['shortname' => 'eqms']);
if (!$service) {
    $id = $DB->insert_record('external_services', (object) [
        'name' => 'EQMS (read only)', 'shortname' => 'eqms', 'enabled' => 1, 'restrictedusers' => 0,
        'downloadfiles' => 0, 'uploadfiles' => 0, 'timecreated' => time(),
    ]);
    $service = $DB->get_record('external_services', ['id' => $id]);
}
foreach (['core_webservice_get_site_info', 'core_course_get_courses_by_field', 'core_enrol_get_enrolled_users',
        'gradereport_user_get_grade_items'] as $function) {
    if (!$DB->record_exists('external_services_functions', ['externalserviceid' => $service->id, 'functionname' => $function])) {
        $DB->insert_record('external_services_functions', (object) ['externalserviceid' => $service->id, 'functionname' => $function]);
    }
}
$token = $DB->get_field('external_tokens', 'token', ['externalserviceid' => $service->id, 'userid' => $admin->id]);
if (!$token) {
    $token = \core_external\util::generate_token(EXTERNAL_TOKEN_PERMANENT, $service, $admin->id, context_system::instance());
}
file_put_contents('/seed/out/token', $token);

// A course whose short name the EQMS links to.
$course = $DB->get_record('course', ['shortname' => 'CS101-F25']);
if (!$course) {
    $course = create_course((object) ['fullname' => 'Programming Fundamentals (Fall 2025)', 'shortname' => 'CS101-F25',
        'category' => 1, 'enablecompletion' => 0]);
}

// Students, with the EQMS student number in the Moodle ID number field.
$students = [];
$enrol = enrol_get_plugin('manual');
$instance = $DB->get_record('enrol', ['courseid' => $course->id, 'enrol' => 'manual'], '*', MUST_EXIST);
$role = $DB->get_record('role', ['shortname' => 'student'], '*', MUST_EXIST);
foreach (['S01' => 'Aisha', 'S02' => 'Bilal', 'S03' => 'Chen'] as $number => $first) {
    $user = $DB->get_record('user', ['username' => strtolower($number)]);
    if (!$user) {
        $id = user_create_user((object) ['username' => strtolower($number), 'password' => 'Synthetic-1!' . $number,
            'firstname' => $first, 'lastname' => 'Synthetic', 'email' => strtolower($number) . '@student.example.test',
            'idnumber' => $number, 'auth' => 'manual', 'confirmed' => 1, 'mnethostid' => $CFG->mnet_localhost_id]);
        $user = $DB->get_record('user', ['id' => $id]);
    }
    $enrol->enrol_user($instance, $user->id, $role->id);
    $students[$number] = $user;
}

// Grade items: the ASSESSMENT-CLO convention, plus one without a CLO and one without an ID number (both skipped).
$items = ['Midterm CLO1' => ['MID-CLO1', 50], 'Midterm CLO2' => ['MID-CLO2', 50], 'Final CLO1' => ['FINAL-CLO1', 100],
    'Participation' => ['PART', 10], 'Bonus quiz' => ['', 10]];
$marks = ['MID-CLO1' => [40, 30, 20], 'MID-CLO2' => [45, 25, 35], 'FINAL-CLO1' => [80, 65, 50], 'PART' => [9, 8, 7], '' => [5, 6, 7]];
foreach ($items as $name => [$idnumber, $max]) {
    $item = grade_item::fetch(['courseid' => $course->id, 'itemname' => $name]);
    if (!$item) {
        $item = new grade_item(['courseid' => $course->id, 'itemtype' => 'manual', 'itemname' => $name,
            'idnumber' => $idnumber, 'grademax' => $max, 'grademin' => 0, 'gradetype' => GRADE_TYPE_VALUE]);
        $item->insert();
    }
    $i = 0;
    foreach ($students as $user) {
        $item->update_final_grade($user->id, $marks[$idnumber][$i++], 'import');
    }
}
grade_regrade_final_grades($course->id);
echo "seeded: service eqms, course CS101-F25, 3 students, 5 grade items; token written to runtime/token\n";
