function Get-AndroidVersionCode([string]$Version) {
    if($Version -cnotmatch '\A(0|[1-9][0-9]{0,3})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\z'){
        throw "Expected a numeric MAJOR.MINOR.PATCH tag such as 0.1.0"
    }
    $code = [long]$Matches[1] * 1000000 + [long]$Matches[2] * 1000 + [long]$Matches[3]
    if($code -lt 1 -or $code -gt 2099999999){throw 'Version outside supported Android range'}
    return [int]$code
}
